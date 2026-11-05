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
    const { describe, it, expect } = import.meta.vitest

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
}
