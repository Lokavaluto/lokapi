import { t as httpRequestType } from '@0k/types-request'
import { legacyToUri, parseUri } from '../uri'

import * as t from '../type'
import { Record } from '../record'
import type UserAccount from './odoo/userAccount'

/**
 * Base object to implement common API between data from
 * different backends. It can support multiple backends
 * for one object.
 */
export class BridgeObject {

    // XXXvlab: TODO: define IBackend
    protected backends: { [index: string]: any }
    protected parent: any
    protected jsonData: any  // XXXvlab: will need to put t.JsonData and data validators

    constructor (backends: { [index: string]: any }, parent, jsonData) {
        this.backends = backends
        this.parent = parent
        this.jsonData = jsonData
    }
}


export abstract class BackendAbstract {

    protected backends: { [index: string]: t.IBackend }
    protected jsonData

    protected abstract httpRequest: httpRequestType.HttpRequest
    protected abstract base64Encode: t.Base64Encode
    protected abstract persistentStore: t.IPersistentStore
    protected abstract requestLogin (): void
    public abstract requestLocalPassword: (state: string) => Promise<any>

    public abstract splitMemoSupport: boolean

    constructor (backends: any, jsonData: any) {
        this.backends = backends
        this.jsonData = jsonData
    }

    get internalId() {
        return this.jsonData.currency_uri.replace("://", ":")
    }

    get uri () {
        return this.jsonData.currency_uri
    }

    get minCreditAmount () {
        return this.jsonData?.min_credit_amount
    }

    get maxCreditAmount () {
        return this.jsonData?.max_credit_amount
    }

    get safeWalletRecipient () {
        return this.getSafeWalletRecipient()
    }

    /**
     * Get the recipient of the currency's safe wallet, used for
     * reconversions, paid from ``fromUserAccount`` when given.
     *
     * @returns t.IRecipient or ``null`` when there is no safe wallet
     */
    public getSafeWalletRecipient (fromUserAccount?: UserAccount) {
        const recipientData = this.jsonData?.safe_wallet_recipient
        if (!recipientData) {
            return null
        }
        if (recipientData.name && !recipientData.monujo_backends[this.internalId]) {
            console.error(
                `Existing recipient ${JSON.stringify(recipientData.name)} doesn't ` +
                    'have an account in current backend')
            return null
        }
        const recipients = this.makeRecipients(recipientData, fromUserAccount)
        if (recipients.length > 1)
            throw new Error("Received more than 1 safe wallet")
        if (recipients.length === 0)
            throw new Error("Unexpected data for safe wallet")
        return recipients[0]
    }

    /**
     * By using a AsyncGenerator, getTransactions() allows :
     * - client app to request the amount of transaction they need at the pace
     *   they need.
     * - the backend implementation to make http request by batches of the size
     *   they want to optimize caching of server or other consideration.
     * It is also a constraint that is required to solve ordering issues when
     * several sources of transactions are to be re-ordered without asking all
     * transactions at once.
     */
    public async * getTransactions (order: any): AsyncGenerator {
        throw new Error('Backend does not implement `.getTransactions()` yet.')
    }

    public get userAccounts (): Record<string, any> {
        throw new Error('Backend does not implement `.userAccounts` yet.')
    }

    public async hasUserAccountValidationRights (): Promise<boolean> {
        return (await this.getUserAccountsWithRight('activate')).length > 0
    }


    /**
     * Check if any of the current user's accounts on this backend
     * carry the given authorized action (prefetched in
     * ``backend_credentials``).
     */
    private _hasAuthorizedAction (action: string): boolean {
        const accounts = this.jsonData?.accounts || []
        return accounts.some(
            (a: any) => a.authorized_actions?.includes(action)
        )
    }


    /**
     * Check if the current user can activate/validate user accounts
     * on the administrative backend.
     *
     * Uses ``authorized_actions`` prefetched in
     * ``backend_credentials`` — no HTTP call.
     *
     * @returns Promise<boolean>
     */
    public async hasUserAccountValidationRightsForAdministrativeBackend (): Promise<boolean> {
        return this._hasAuthorizedAction("activate")
    }


    public async hasUserAccountValidationRightsForFinancialBackend (): Promise<boolean> {
        const results = await Promise.all(
            Object.values(this.userAccounts).map((a: any) =>
                a.hasUserAccountValidationRightsForFinancialBackend
                    ? a.hasUserAccountValidationRightsForFinancialBackend()
                    : false
            )
        )
        return results.reduce((a: boolean, b: boolean) => a || b, false)
    }

    public async hasCreditRequestValidationRights (): Promise<boolean> {
        return (await this.getUserAccountsWithRight('validate-credit-request')).length > 0
    }


    /**
     * Check if the current user can set permissions
     * on the administrative backend.
     *
     * Uses ``authorized_actions`` prefetched in
     * ``backend_credentials`` — no HTTP call.
     *
     * @returns Promise<boolean>
     */
    public async canSetPermissionsForAdministrativeBackend (): Promise<boolean> {
        return this._hasAuthorizedAction("activate")
    }


    /**
     * Check if the current user can set permissions
     * on the financial backend.
     *
     * Aggregates the result across all user accounts: returns
     * true as soon as any user account reports the right on its
     * financial backend.
     *
     * @returns Promise<boolean>
     */
    public async canSetPermissionsForFinancialBackend (): Promise<boolean> {
        const results = await Promise.all(
            Object.values(this.userAccounts).map((a: any) =>
                a.canSetPermissionsForFinancialBackend
                    ? a.canSetPermissionsForFinancialBackend()
                    : false
            )
        )
        return results.reduce((a: boolean, b: boolean) => a || b, false)
    }


    /**
     * Check if the current user can validate credit requests
     * on the administrative backend.
     *
     * Uses ``authorized_actions`` prefetched in
     * ``backend_credentials`` — no HTTP call.
     *
     * @returns Promise<boolean>
     */
    public async hasCreditRequestValidationRightsForAdministrativeBackend (): Promise<boolean> {
        return this._hasAuthorizedAction("validate-credit-request")
    }


    public async hasCreditRequestValidationRightsForFinancialBackend (): Promise<boolean> {
        const results = await Promise.all(
            Object.values(this.userAccounts).map((a: any) =>
                a.hasCreditRequestValidationRightsForFinancialBackend
                    ? a.hasCreditRequestValidationRightsForFinancialBackend()
                    : false
            )
        )
        return results.reduce((a: boolean, b: boolean) => a || b, false)
    }

    /**
     * Build the recipients of a partner's wallets in this backend.
     *
     * @param jsonData partner data returned by the administrative
     *   backend
     * @param fromUserAccount optional user account of this backend
     *   the recipients are paid from. Without it, backends supporting
     *   several user accounts choose one only when this is
     *   unambiguous.
     *
     * @returns t.IRecipient[]
     */
    abstract makeRecipients (
        jsonData: t.JsonData,
        fromUserAccount?: UserAccount,
    ): t.IRecipient[]

    /**
     * Get list of Recipients (contacts with an account information
     * that can receive money from me) matching given string
     * filter. Note that if value is empty, it'll list only all the
     * recipients connected to favorite accounts. If value is not
     * empty, it'll filter by value in all recipient (favorites or
     * not) and return result ordered by `favorite` and `name`.
     *
     * @param value The given string will be searched in name, email, phone
     * @param fromUserAccount optional user account of this backend
     *   paying the recipients: it is sent to the administrative
     *   backend, which applies its restriction rules, and the
     *   recipients are bound to it.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @returns AsyncIterable<t.IRecipient>
     */
    public async * searchRecipients (
        value: string,
        fromUserAccount?: UserAccount,
    ): AsyncIterable<t.IRecipient> {
        for await (const elt of this.searchRecipientsWithEntrypoint(
            '/partner/search', value, fromUserAccount,
        )) {
            yield elt
        }
    }


    /**
     * Check if the current user can set permissions on other
     * wallets on this backend.
     *
     * Combines administrative and financial backend checks: both
     * must report the right.
     *
     * @returns Promise<boolean>
     */
    public async canSetPermissions (): Promise<boolean> {
        return (await this.getUserAccountsWithRight('set-permissions')).length > 0
    }


    /**
     * Check if the current user can search all recipients
     * (without restriction rules) on this backend.
     *
     * Uses ``authorized_actions`` prefetched in
     * ``backend_credentials`` — no HTTP call.
     *
     * @returns Promise<boolean>
     */
    public async canSearchAllRecipients (): Promise<boolean> {
        return (await this.getUserAccountsWithRight('search-all-recipients')).length > 0
    }

    /** Both administrative and financial rights must belong to the same wallet. */
    public async getUserAccountsWithRight (action: string): Promise<UserAccount[]> {
        const methods = {
            'activate': 'hasUserAccountValidationRights',
            'validate-credit-request': 'hasCreditRequestValidationRights',
            'set-permissions': 'canSetPermissions',
            'search-all-recipients': 'canSearchAllRecipients',
        }
        const method = methods[action]
        if (!method) throw new Error(`Unknown admin action: ${action}`)
        const accounts = Object.values(this.userAccounts) as UserAccount[]
        const allowed = await Promise.all(accounts.map(a => a[method]?.() ?? false))
        return accounts.filter((_, i) => allowed[i])
    }


    private async * searchRecipientsWithEntrypoint (
        entrypoint: string,
        value: string,
        fromUserAccount?: UserAccount,
    ): AsyncIterable<t.IRecipient> {
        let offset = 0
        const limit = 30
        while (true) {
            const partners = await this.backends.odoo.$get(entrypoint, {
                value: value,
                backend_keys: [this.internalId],
                ...(fromUserAccount
                    ? { sender_wallet_ident: fromUserAccount.internalId }
                    : {}),
                offset,
                limit,
                order: 'is_favorite desc, name',
            })
            for (const partnerData of partners.rows) {
                const backendRecipients =
                    this.makeRecipients(partnerData, fromUserAccount)
                for (const recipient of backendRecipients) {
                    yield recipient
                }
            }
            if (partners.rows.length < limit) return
            offset += limit
        }
    }

    /**
     * Get recipient (contact with an account information that can
     * receive money from me) matching given data.
     *
     * @param data internal key required by the backend: ``rp``, the
     *   partner, and ``rpb``, the wallet of the recipient
     * @param fromUserAccount optional user account of this backend
     *   paying the recipient, which is bound to it
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     *
     * @returns Promise<t.IRecipient>
     */
    public async searchRecipientByUri(
        data: t.JsonData,
        fromUserAccount?: UserAccount,
    ): Promise<t.IRecipient> {
        let partner = await this.backends.odoo.$get(
            '/partner/get_recipient_by_uri',
            {
                data,
                backend_keys: [ this.internalId ],
            }
        )
        // The partner data lists all the partner's wallets of this
        // backend: only keep the requested one.
        const walletRef = data.rpb as string
        let recipients = this.makeRecipients(partner, fromUserAccount)
        if (walletRef) {
            recipients = recipients.filter(
                (recipient) => recipient.isWalletDesignatedBy(walletRef),
            )
        }
        if (recipients.length !== 1) {
            throw new Error(
                `Expected one wallet of the recipient for ${walletRef}, ` +
                    `got ${recipients.length}`,
            )
        }
        return recipients[0]
    }
}


export const Transaction = Record(BridgeObject, {
    date: {
        order: {
            orderFn: (x: any, y: any) => x.getTime() - y.getTime(),
        },
    },
})



/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest

    /**
     * Backend ``comchain:Test`` whose recipients record the user
     * account they were built for.
     */
    class TestBackend extends BackendAbstract {
        httpRequest = vi.fn()
        base64Encode = vi.fn()
        persistentStore = { get: vi.fn(), set: vi.fn(), del: vi.fn() } as any
        async requestLogin () {}
        requestLocalPassword = vi.fn()
        splitMemoSupport = false
        // Wallet keys of the partner's recipients
        walletKeys = ['comchain:dddd']
        makeRecipients (jsonData: t.JsonData, fromUserAccount?: UserAccount) {
            return this.walletKeys.map((walletKey) => ({
                walletKey,
                jsonData,
                fromUserAccount,
                isWalletDesignatedBy: (walletRef: string) => walletRef === walletKey,
            })) as any
        }
    }

    function makeBackend () {
        const odoo = {
            $get: vi.fn(async (..._args: any[]): Promise<any> => ({ rows: [{ name: 'Bob' }] })),
        }
        const backend = new TestBackend({ odoo }, { currency_uri: 'comchain://Test' })
        return { backend, odoo }
    }

    async function collect (recipients: AsyncIterable<any>) {
        const result = []
        for await (const recipient of recipients) result.push(recipient)
        return result
    }

    describe('BackendAbstract.searchRecipients source wallet', () => {

        it('sends the source wallet and binds the recipients to it', async () => {
            const { backend, odoo } = makeBackend()
            const source = { internalId: 'comchain:bbbb' } as any

            const [recipient] = await collect(backend.searchRecipients('bob', source))

            expect(odoo.$get.mock.calls[0][1].sender_wallet_ident).toBe('comchain:bbbb')
            expect(recipient.fromUserAccount).toBe(source)
        })

        it('sends no source wallet when none is given', async () => {
            const { backend, odoo } = makeBackend()

            const [recipient] = await collect(backend.searchRecipients('bob'))

            expect(odoo.$get.mock.calls[0][1]).not.toHaveProperty('sender_wallet_ident')
            expect(recipient.fromUserAccount).toBeUndefined()
        })
    })

    describe('BackendAbstract.searchRecipientByUri', () => {

        it('returns the designated wallet of the partner, paid from the source', async () => {
            const { backend, odoo } = makeBackend()
            backend.walletKeys = ['comchain:dddd', 'comchain:eeee']
            const source = { internalId: 'comchain:bbbb' } as any

            const recipient: any = await backend.searchRecipientByUri(
                { rp: 7, rpb: 'comchain:eeee' }, source,
            )

            expect(recipient.walletKey).toBe('comchain:eeee')
            expect(recipient.fromUserAccount).toBe(source)
            expect(odoo.$get.mock.calls[0][1].data).toEqual({ rp: 7, rpb: 'comchain:eeee' })
        })

        it('refuses when no wallet of the partner is designated', async () => {
            const { backend } = makeBackend()

            await expect(backend.searchRecipientByUri(
                { rp: 7, rpb: 'comchain:ffff' },
            )).rejects.toThrow('got 0')
        })

        it('refuses when several wallets of the partner are designated', async () => {
            const { backend } = makeBackend()
            backend.walletKeys = ['comchain:dddd', 'comchain:dddd']

            await expect(backend.searchRecipientByUri(
                { rp: 7, rpb: 'comchain:dddd' },
            )).rejects.toThrow('got 2')
        })
    })

    describe('BackendAbstract.getSafeWalletRecipient', () => {

        function makeBackendWithSafeWallet () {
            const backend = new TestBackend({ odoo: {} }, {
                currency_uri: 'comchain://Test',
                safe_wallet_recipient: {
                    name: 'Safe', monujo_backends: { 'comchain:Test': ['5afe'] },
                },
            })
            backend.walletKeys = ['comchain:5afe']
            return backend
        }

        it('binds the safe wallet recipient to the given account', () => {
            const backend = makeBackendWithSafeWallet()
            const source = { internalId: 'comchain:bbbb' } as any

            const recipient: any = backend.getSafeWalletRecipient(source)

            expect(recipient.walletKey).toBe('comchain:5afe')
            expect(recipient.fromUserAccount).toBe(source)
        })

        it('is built without source by the safeWalletRecipient getter', () => {
            const recipient: any = makeBackendWithSafeWallet().safeWalletRecipient

            expect(recipient.walletKey).toBe('comchain:5afe')
            expect(recipient.fromUserAccount).toBeUndefined()
        })

        it('is null without safe wallet', () => {
            const { backend } = makeBackend()

            expect(backend.getSafeWalletRecipient()).toBeNull()
        })
    })
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest
    describe('admin rights belong to one wallet', () => {
        it('does not combine administrative rights on A with financial rights on B', async () => {
            const { default: AccountClass } = await import('./odoo/userAccount')
            const backend: any = Object.create(BackendAbstract.prototype)
            const wallets = [true, false].map(admin => {
                const account: any = Object.create(AccountClass.prototype)
                account.jsonData = { active: true, authorized_actions: admin
                    ? ['activate', 'validate-credit-request', 'search-all-recipients'] : [] }
                account.hasUserAccountValidationRightsForFinancialBackend = vi.fn(async () => !admin)
                account.hasCreditRequestValidationRightsForFinancialBackend = vi.fn(async () => !admin)
                account.canSetPermissionsForFinancialBackend = vi.fn(async () => !admin)
                return account
            })
            Object.defineProperty(backend, 'userAccounts', { value: wallets })
            expect(await backend.hasUserAccountValidationRights()).toBe(false)
            expect(await backend.hasCreditRequestValidationRights()).toBe(false)
            expect(await backend.canSetPermissions()).toBe(false)
            wallets[0].hasCreditRequestValidationRightsForFinancialBackend.mockResolvedValue(true)
            expect(await backend.getUserAccountsWithRight('validate-credit-request')).toEqual([wallets[0]])
            wallets[0].jsonData.active = false
            expect(await backend.hasCreditRequestValidationRights()).toBe(false)
            expect(await backend.canSearchAllRecipients()).toBe(false)
        })
    })
}
