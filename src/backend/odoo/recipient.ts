import { e as httpRequestExc } from '@0k/types-request'

import * as t from '../../type'
import { buildWalletUri, parseUri } from '../../uri'

import { Contact } from './contact'
import UserAccount from './userAccount'


export default abstract class Recipient extends Contact implements t.IRecipient {

    abstract fromUserAccount: UserAccount
    abstract userAccountInternalId: string

    /**
     * Plugin-specific identifier for this recipient's wallet.
     */
    abstract ident: string

    /** Public name of this destination wallet, absent on older servers. */
    get walletLabel (): string | null {
        return this.jsonData.odoo?.wallet_labels?.[this.parent.internalId]?.[this.ident] || null
    }

    /**
     * Whether the owner of this wallet has other wallets of the same
     * currency among those returned with this recipient, for instance
     * in a search result. An application can then name an unnamed
     * wallet to tell it apart from the others.
     */
    get hasSiblingWallets (): boolean {
        const idents = this.jsonData.odoo?.monujo_backends?.[this.parent.internalId]
        return Array.isArray(idents) && idents.length > 1
    }

    /**
     * Favorite wallets of the user among those listed with this
     * recipient, by backend, or ``undefined`` when the server sets
     * favorites on partners (older servers).
     */
    private get walletFavorites (): { [backendId: string]: string[] } | undefined {
        return this.jsonData.odoo?.wallet_favorites
    }

    /**
     * Whether this wallet is a favorite of the user. A favorite is one
     * wallet of a recipient, not all the wallets of its owner; with an
     * older server it is the owner, whatever the wallet.
     */
    get is_favorite (): boolean {
        const favorites = this.walletFavorites
        if (!favorites) return super.is_favorite
        return (favorites[this.parent.internalId] || []).includes(this.ident)
    }

    set is_favorite (value: boolean) {
        const favorites = this.walletFavorites
        if (!favorites) {
            super.is_favorite = value
            return
        }
        const backendId = this.parent.internalId
        const others = (favorites[backendId] || []).filter(
            (ident) => ident !== this.ident
        )
        const idents = value ? [...others, this.ident] : others
        // A new object each time, set on ``jsonData.odoo`` like the
        // partner flag: reactive wrappers of the data see the change.
        const { [backendId]: _dropped, ...otherBackends } = favorites
        const walletFavorites = idents.length
            ? { ...otherBackends, [backendId]: idents }
            : otherBackends
        this.jsonData.odoo.wallet_favorites = walletFavorites
        // What apps unaware of wallet favorites read on this data
        this.jsonData.odoo.is_favorite = Object.keys(walletFavorites).length > 0
    }

    /**
     * Add this wallet to the favorites of the user.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     */
    public async setFavorite (): Promise<void> {
        if (!this.walletFavorites) return super.setFavorite()
        await this.fromUserAccount.lccApi.$post(
            `/wallet/${this.ident}/favorite/set`, null, 'wallet/0',
        )
        this.is_favorite = true
    }

    /**
     * Remove this wallet from the favorites of the user.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     */
    public async unsetFavorite (): Promise<void> {
        if (!this.walletFavorites) return super.unsetFavorite()
        await this.fromUserAccount.lccApi.$post(
            `/wallet/${this.ident}/favorite/unset`, null, 'wallet/0',
        )
        this.is_favorite = false
    }

    /**
     * Full wallet URI for this recipient.
     *
     * Built from the backend's engine and currency identifier
     * combined with this recipient's ``ident``.
     */
    get walletUri (): string {
        const { engine, currencyIdent } = parseUri(this.parent.uri)
        return buildWalletUri(engine, currencyIdent, this.ident)
    }

    /**
     * Whether ``walletRef`` designates this recipient's wallet.
     *
     * ``walletRef`` is either a wallet backend key
     * (``<engine>:<wallet ident>``, where a ``@<host>`` suffix is
     * ignored as the administrative backend does) or a wallet URI in
     * this recipient's currency.
     */
    public isWalletDesignatedBy (walletRef: string): boolean {
        let walletKey = walletRef
        if (walletRef.includes('://')) {
            const { engine, currencyIdent, resource } = parseUri(walletRef)
            if (
                resource?.kind !== 'wallet' ||
                currencyIdent !== parseUri(this.parent.uri).currencyIdent
            ) {
                return false
            }
            walletKey = `${engine}:${resource.ident}`
        }
        return (
            this.normalizeWalletKey(walletKey.split('@', 1)[0]) ===
            this.normalizeWalletKey(this.userAccountInternalId)
        )
    }

    /**
     * Normalize a wallet backend key before comparing it. Backends
     * whose wallet identifiers have several spellings override it.
     */
    protected normalizeWalletKey (walletKey: string): string {
        return walletKey
    }

    abstract prepareTransfer (
        amount: string,
        senderMemo: string,
        recipientMemo: string,
        signal: AbortSignal,
    ): Promise<t.ITransaction[]>


    /**
     * Update account on both administrative and financial backends.
     *
     * The accountData structure is opaque at this level and
     * defined by the financial backend implementation.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @returns Promise<any>
     */
    public async updateAccount (accountData: any): Promise<any> {
        const financialResult =
            await this.updateAccountForFinancialBackend(accountData)
        await this.updateAccountForAdministrativeBackend(accountData)
        return financialResult
    }


    /**
     * Update account on the administrative backend via the LCC API
     * ``POST /wallet/<ident>/update`` endpoint.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @returns Promise<any>
     */
    public async updateAccountForAdministrativeBackend (
        accountData: any,
    ): Promise<any> {
        return this.fromUserAccount.lccApi.$post(
            `/wallet/${this.ident}/update`,
            { data: accountData },
            'wallet/0',
        )
    }


    /**
     * Update account on the financial backend. Override in
     * backend-specific implementations.
     */
    public async updateAccountForFinancialBackend (
        accountData: any,
    ): Promise<any> {
        throw new Error('updateAccountForFinancialBackend not implemented for this backend')
    }


    /**
     * Archive this recipient's wallet via the LCC API
     * ``POST /wallet/<ident>/archive`` endpoint.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @returns Promise<boolean>
     */
    public async archive (): Promise<boolean> {
        return this.fromUserAccount.lccApi.$post(
            `/wallet/${this.ident}/archive`,
            null,
            'wallet/0',
        )
    }


    /**
     * Request if administrative backend allows current account to
     * transfer to given recipient account.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @param recipient The recipient to which we check if transfer is allowed
     *
     * @returns boolean
     */
    public async isTransferAllowedByAdministrativeBackend (): Promise<Boolean> {
        try {
            return await this.backends.odoo.$get('/partner/is_transaction_allowed', {
                sender_wallet_ident: this.fromUserAccount.internalId,
                recipient_wallet_ident: this.userAccountInternalId
            })
        } catch(err) {
            if (err instanceof httpRequestExc.HttpError && err.code === 404) {
                // We want to support server without this feature
                return true
            }
            throw err
        }
    }
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest

    /** Recipient whose wallet is ``comchain:abcd`` in currency ``Test``. */
    class TestRecipient extends Recipient {
        fromUserAccount = null as any
        userAccountInternalId = 'comchain:abcd'
        ident = 'abcd'
        async prepareTransfer () { return [] }
    }

    function designates (walletRef: string) {
        const recipient = new TestRecipient({}, { uri: 'comchain://Test' }, {})
        return recipient.isWalletDesignatedBy(walletRef)
    }

    describe('Recipient.walletLabel', () => {
        function makeRecipient (odoo: any) {
            return new TestRecipient({}, { uri: 'comchain://Test', internalId: 'comchain:Test' }, { odoo })
        }

        it('selects the exact wallet label within its currency, keeping the partner name', () => {
            const recipient = makeRecipient({
                name: 'Alice',
                wallet_labels: {
                    'comchain:Test': { other: 'Personal', abcd: 'Shop' },
                    'comchain:Other': { abcd: 'Other currency' },
                },
            })
            expect(recipient.walletLabel).toBe('Shop')
            expect(recipient.name).toBe('Alice')
        })

        it('does not borrow another wallet or currency label', () => {
            expect(makeRecipient({ wallet_labels: {
                'comchain:Test': { other: 'Personal' },
                'comchain:Other': { abcd: 'Other currency' },
            } }).walletLabel).toBeNull()
        })

        it('supports unnamed wallets and older server responses', () => {
            expect(makeRecipient({}).walletLabel).toBeNull()
            expect(makeRecipient({ wallet_labels: {} }).walletLabel).toBeNull()
            expect(makeRecipient({ wallet_labels: {
                'comchain:Test': { abcd: '' },
            } }).walletLabel).toBeNull()
        })

        it('reads updated metadata after a rename', () => {
            const data = { wallet_labels: { 'comchain:Test': { abcd: 'Shop' } } }
            const recipient = makeRecipient(data)
            data.wallet_labels['comchain:Test'].abcd = 'Workshop'
            expect(recipient.walletLabel).toBe('Workshop')
        })
    })

    describe('Recipient.hasSiblingWallets', () => {
        function makeRecipient (odoo: any) {
            return new TestRecipient({}, { uri: 'comchain://Test', internalId: 'comchain:Test' }, { odoo })
        }

        it('tells when the owner has other wallets of the currency in the same result', () => {
            expect(makeRecipient({
                monujo_backends: { 'comchain:Test': ['abcd', 'other'] },
            }).hasSiblingWallets).toBe(true)
        })

        it('ignores a single wallet, other currencies and older server responses', () => {
            expect(makeRecipient({
                monujo_backends: { 'comchain:Test': ['abcd'] },
            }).hasSiblingWallets).toBe(false)
            expect(makeRecipient({
                monujo_backends: {
                    'comchain:Test': ['abcd'],
                    'comchain:Other': ['abcd', 'other'],
                },
            }).hasSiblingWallets).toBe(false)
            expect(makeRecipient({}).hasSiblingWallets).toBe(false)
        })
    })

    describe('Recipient.isWalletDesignatedBy', () => {

        it('accepts its wallet backend key', () => {
            expect(designates('comchain:abcd')).toBe(true)
        })

        it('ignores a host suffix, as the administrative backend does', () => {
            expect(designates('comchain:abcd@host.example.com')).toBe(true)
        })

        it('refuses another wallet', () => {
            expect(designates('comchain:dddd')).toBe(false)
        })

        it('accepts its wallet URI in its currency', () => {
            expect(designates('comchain://Test/wallet/abcd')).toBe(true)
        })

        it('refuses its wallet URI in another currency', () => {
            expect(designates('comchain://Other/wallet/abcd')).toBe(false)
        })

        it('refuses a URI that is not a wallet URI', () => {
            expect(designates('comchain://Test/user/abcd')).toBe(false)
        })
    })

    describe('Recipient favorites', () => {
        /** Two wallets of one person, made from the same search row. */
        function makeSiblings (odoo: any) {
            const $post = vi.fn(async () => ({}))
            const $put = vi.fn(async () => ({}))
            const backends = { odoo: { $put } }
            const parent = { uri: 'comchain://Test', internalId: 'comchain:Test' }
            const make = (ident: string) => {
                const recipient = new TestRecipient(backends, parent, { odoo })
                recipient.ident = ident
                recipient.fromUserAccount = { lccApi: { $post } }
                return recipient
            }
            return { shop: make('abcd'), savings: make('ef01'), $post, $put, odoo }
        }

        it('reads the favorite of its own wallet and currency', () => {
            const { shop, savings } = makeSiblings({
                id: 7, is_favorite: true,
                wallet_favorites: {
                    'comchain:Test': ['ef01'],
                    'comchain:Other': ['abcd'],
                },
            })
            expect(shop.is_favorite).toBe(false)
            expect(savings.is_favorite).toBe(true)
        })

        it('sets and unsets one wallet, leaving its siblings alone', async () => {
            const { shop, savings, $post, $put, odoo } = makeSiblings({
                id: 7, is_favorite: false, wallet_favorites: {},
            })

            await shop.setFavorite()
            expect($post).toHaveBeenLastCalledWith(
                '/wallet/abcd/favorite/set', null, 'wallet/0',
            )
            expect([shop.is_favorite, savings.is_favorite]).toEqual([true, false])
            expect(odoo.wallet_favorites).toEqual({ 'comchain:Test': ['abcd'] })
            expect(odoo.is_favorite).toBe(true)

            await savings.toggleFavorite()
            expect($post).toHaveBeenLastCalledWith(
                '/wallet/ef01/favorite/set', null, 'wallet/0',
            )
            expect([shop.is_favorite, savings.is_favorite]).toEqual([true, true])

            await shop.toggleFavorite()
            expect($post).toHaveBeenLastCalledWith(
                '/wallet/abcd/favorite/unset', null, 'wallet/0',
            )
            expect([shop.is_favorite, savings.is_favorite]).toEqual([false, true])

            await savings.unsetFavorite()
            expect(odoo.wallet_favorites).toEqual({})
            expect(odoo.is_favorite).toBe(false)
            expect($put).not.toHaveBeenCalled()
        })

        it('keeps the state when the server refuses', async () => {
            const { shop, $post } = makeSiblings({ id: 7, wallet_favorites: {} })
            $post.mockRejectedValueOnce(new Error('refused'))
            await expect(shop.setFavorite()).rejects.toThrow('refused')
            expect(shop.is_favorite).toBe(false)
        })

        it('sets the partner as favorite with a server unaware of wallet favorites', async () => {
            const { shop, savings, $post, $put } = makeSiblings({
                id: 7, is_favorite: false,
            })

            await shop.toggleFavorite()
            expect($put).toHaveBeenLastCalledWith('/partner/7/favorite/set')
            expect([shop.is_favorite, savings.is_favorite]).toEqual([true, true])
            await savings.toggleFavorite()
            expect($put).toHaveBeenLastCalledWith('/partner/7/favorite/unset')
            expect([shop.is_favorite, savings.is_favorite]).toEqual([false, false])
            expect($post).not.toHaveBeenCalled()
        })
    })
}
