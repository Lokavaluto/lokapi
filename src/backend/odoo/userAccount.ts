import { BridgeObject } from '..'
import { e as httpRequestExc } from '@0k/types-request'
import { t } from '../..'
import { singleton } from '../../cache'
import { buildUserUri, parseUri } from '../../uri'
import { LccApiClient } from '../../rest/lccApi'
import { InvalidWalletLabel, PermissionDenied } from '../../exception'
import {
    checkWalletLabelFormat,
    normalizeWalletLabel,
    walletLabelErrorFromResponse,
} from '../../walletLabel'
import PaymentRequest from './paymentRequest'
import RecurrentContract from './recurrentContract'


export default abstract class UserAccount extends BridgeObject {

    abstract internalId: string
    abstract getAccounts(): Promise<any[]>

    /**
     * Plugin-specific identifier for this user account.
     */
    abstract ident: string

    /**
     * Full user URI for LCC API identity headers.
     *
     * Built from the backend's engine and currency identifier
     * combined with this account's ``ident``.
     */
    get uri (): string {
        const { engine, currencyIdent } = parseUri(this.parent.uri)
        return buildUserUri(engine, currencyIdent, this.ident)
    }

    get isTopUpAllowed() {
        return this.jsonData?.is_topup_allowed !== false
    }

    get isPaymentRequestAllowed() {
        return this.jsonData?.is_payment_request_allowed === true
    }

    /**
     * Recipient of the currency's safe wallet, used for reconversions,
     * paid from this user account, or ``null`` when this account may not
     * reconvert.
     */
    get safeWalletRecipient () {
        if (!this._hasAuthorizedAction('reconvert')) return null
        return this.parent.getSafeWalletRecipient(this)
    }

    /**
     * Name given to this wallet by its owner, or ``null``.
     */
    get label (): string | null {
        return this.jsonData?.label || null
    }

    /**
     * Name this wallet through the LCC API ``POST
     * /wallet/<ident>/label`` endpoint. The name is sent normalised
     * and the one stored by the server is kept.
     *
     * @param label  New name of the wallet
     * @param caller  Optional caller account, for an admin naming
     *     another user's wallet.  Defaults to ``this``.
     *
     * @throws {InvalidWalletLabel} before any request when the name
     *     format is invalid, or when the server refuses it (e.g.
     *     ``not-unique``).
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     */
    public async setLabel (label: string, caller?: UserAccount): Promise<void> {
        const reason = checkWalletLabelFormat(label)
        if (reason) throw new InvalidWalletLabel(reason)
        let result
        try {
            result = await (caller || this).lccApi.$post(
                `/wallet/${this.ident}/label`,
                { label: normalizeWalletLabel(label) },
                'wallet/0',
            )
        } catch (err) {
            const serverReason = walletLabelErrorFromResponse(err)
            if (serverReason) throw new InvalidWalletLabel(serverReason, err.data)
            throw err
        }
        this.jsonData.label = result.label
    }

    /**
     * LCC API client pre-configured with this user account's
     * identity header.  Use for ``wallet/*`` and ``recipient/*``
     * endpoints.
     *
     * The ``features`` argument is per-call — pass the feature
     * string that the target endpoint expects (e.g. ``"wallet/0"``).
     *
     * Example::
     *
     *     await this.lccApi.$post("/wallet/0xabc/archive", null, "wallet/0")
     *
     */
    @singleton
    get lccApi (): LccApiClient {
        return new LccApiClient(
            this.backends.odoo,
            this.uri,
        )
    }


    // -- Authorized actions (from prefetched backend_credentials) --

    /**
     * Check if this account carries the given authorized action.
     * Inactive accounts are never authorized.
     */
    private _hasAuthorizedAction (action: string): boolean {
        if (!this.jsonData?.active) return false
        return this.jsonData?.authorized_actions?.includes(action) ?? false
    }


    /**
     * Whether this account can activate/validate user accounts.
     * Combines administrative (``authorized_actions``) and
     * financial backend checks.
     */
    public async hasUserAccountValidationRights (): Promise<boolean> {
        return this._hasAuthorizedAction("activate") &&
            await this.hasUserAccountValidationRightsForFinancialBackend()
    }

    /**
     * Financial backend check for user account validation rights.
     * Override in backend chains (e.g. comchain reads from blockchain).
     */
    public async hasUserAccountValidationRightsForFinancialBackend (): Promise<boolean> {
        return true
    }


    /**
     * Whether this account can validate credit requests.
     * Combines administrative and financial backend checks.
     */
    public async hasCreditRequestValidationRights (): Promise<boolean> {
        return this._hasAuthorizedAction("validate-credit-request") &&
            await this.hasCreditRequestValidationRightsForFinancialBackend()
    }

    /**
     * Financial backend check for credit request validation rights.
     * Override in backend chains.
     */
    public async hasCreditRequestValidationRightsForFinancialBackend (): Promise<boolean> {
        return true
    }


    /**
     * Whether this account can search all recipients
     * (without restriction rules).
     */
    public canSearchAllRecipients (): boolean {
        return this._hasAuthorizedAction("search-all-recipients")
    }


    /**
     * Whether this account can set permissions on other wallets.
     * Combines administrative and financial backend checks.
     */
    public async canSetPermissions (): Promise<boolean> {
        return this._hasAuthorizedAction("activate") &&
            await this.canSetPermissionsForFinancialBackend()
    }

    /**
     * Financial backend check for permission-setting rights.
     * Override in backend chains.
     */
    public async canSetPermissionsForFinancialBackend (): Promise<boolean> {
        return true
    }


    /** Pending recipients bound to this admin wallet, never an arbitrary sibling. */
    public async getStagingUserAccounts (): Promise<t.IRecipient[]> {
        if (!(await this.hasUserAccountValidationRights())) {
            throw new PermissionDenied('This wallet cannot validate account creation')
        }
        const accounts: t.IRecipient[] = []
        const limit = 30
        for (let offset = 0; ; offset += limit) {
            const partners = await this.lccApi.$get('/wallet/pending', {
                offset, limit, order: 'name',
            }, 'wallet/0')
            for (const data of partners.rows) {
                accounts.push(...this.parent.makeRecipients(data, this))
            }
            if (partners.rows.length < limit) return accounts
        }
    }

    /** Credit requests explicitly bound to their issuing admin wallet. */
    public async getCreditRequests (): Promise<t.ICreditRequest[]> {
        if (!(await this.hasCreditRequestValidationRights())) {
            throw new PermissionDenied('This wallet cannot validate credit requests')
        }
        let data: any[]
        let explicitIssuer = true
        try {
            data = await this.lccApi.$get('/credit-request/pending', null, 'credit-request/0')
        } catch (err) {
            // Only the targetless discovery GET can select legacy mode. Never
            // reinterpret a refused validation POST as an absent endpoint.
            if (!(err instanceof httpRequestExc.HttpError) || err.code !== 404) throw err
            const issuers = await this.parent.getUserAccountsWithRight('validate-credit-request')
            if (issuers.length !== 1 || issuers[0] !== this) {
                throw new PermissionDenied('Upgrade the server for multi-wallet credit validation')
            }
            explicitIssuer = false
            data = await this.backends.odoo.$get('/partner/credit-requests', {
                backend_keys: [this.parent.internalId],
            })
        }
        return this.makeCreditRequests(data, explicitIssuer)
    }

    /**
     * Paid top-ups whose credit failed, bound to this admin wallet: each
     * gives the reason of the failure. An admin backend that does not
     * list them gives none.
     */
    public async getCreditRequestsInError (): Promise<t.ICreditRequest[]> {
        if (!(await this.hasCreditRequestValidationRights())) {
            throw new PermissionDenied('This wallet cannot validate credit requests')
        }
        let data: any[]
        try {
            data = await this.lccApi.$get('/credit-request/in-error', null, 'credit-request/0')
        } catch (err) {
            if (!(err instanceof httpRequestExc.HttpError) || err.code !== 404) throw err
            return []
        }
        return this.makeCreditRequests(data, true)
    }

    /** Credit requests of this wallet's currency, bound to this wallet. */
    private makeCreditRequests (
        rows: any[], explicitIssuer: boolean,
    ): Promise<t.ICreditRequest[]> {
        return Promise.all(rows.map(row => {
            if (row.monujo_backend[0] !== this.parent.internalId) {
                throw new PermissionDenied('Credit request belongs to another currency')
            }
            return this.parent.makeCreditRequest({ ...row, explicit_issuer: explicitIssuer }, this)
        }))
    }

    /**
     * Search recipients this user account can pay, applying the
     * administrative backend's restriction rules for this account.
     *
     * The recipients are bound to this user account.
     *
     * @param value  Search string matched against name, email, phone
     *
     * @returns AsyncIterable<t.IRecipient>
     */
    public async * searchRecipients (value: string): AsyncIterable<t.IRecipient> {
        yield * this.parent.searchRecipients(value, this)
    }


    /**
     * Get the recipient designated by ``data`` (see the backend's
     * ``searchRecipientByUri``), paid from this user account.
     *
     * @returns Promise<t.IRecipient>
     */
    public async searchRecipientByUri (data: t.JsonData): Promise<t.IRecipient> {
        return this.parent.searchRecipientByUri(data, this)
    }


    /**
     * Search all recipients without restriction rules.
     *
     * This is the per-user-account counterpart of the backend-level
     * ``searchAllRecipients``.  It uses the LCC API endpoint
     * ``GET /recipient/search_all`` which requires user identity
     * and feature headers.
     *
     * @param value  Search string matched against name, email, phone
     *
     * @returns AsyncIterable<t.IRecipient>
     */
    public async * searchAllRecipients (value: string): AsyncIterable<t.IRecipient> {
        let offset = 0
        const limit = 30
        while (true) {
            const partners = await this.lccApi.$get('/recipient/search_all', {
                value,
                backend_keys: [this.parent.internalId],
                offset,
                limit,
                order: 'is_favorite desc, name',
            }, 'recipient/0')
            for (const partnerData of partners.rows) {
                for (const recipient of this.parent.makeRecipients(partnerData, this)) {
                    yield recipient
                }
            }
            if (partners.rows.length < limit) return
            offset += limit
        }
    }


    /**
     * Refresh this user account's data from the administrative
     * backend via the LCC API ``GET /wallet/<ident>/get`` endpoint.
     *
     * @param caller  Optional caller account whose identity is
     *     used for the LCC API request.  Defaults to ``this``.
     *     Pass an admin account to refresh another user's wallet.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     */
    public async refresh (caller?: UserAccount): Promise<void> {
        const freshData = await (caller || this).lccApi.$get(
            `/wallet/${this.ident}/get`, null, 'wallet/0'
        )
        Object.assign(this.jsonData, freshData)
    }


    /**
     * Get contact information (issuer + user) for this user
     * account, suitable for inclusion in PDF reports.
     *
     * Hits the LCC API ``GET /wallet/<ident>/contact-info``
     * endpoint.
     *
     * @param caller  Optional caller account whose identity is
     *     used for the LCC API request.  Defaults to ``this``
     *     (self-retrieval).  Pass an admin account to fetch
     *     another user's contact info (requires appropriate
     *     admin permissions server-side).
     *
     * @returns ``{ issuer, user }`` — each contains name,
     *     street, street2, city, zip, email, phone, mobile,
     *     website, logo.
     *
     * @throws {RequestFailed, APIRequestFailed, InvalidCredentials, InvalidJson}
     */
    public async getContactInformation (caller?: UserAccount): Promise<any> {
        return await (caller || this).lccApi.$get(
            `/wallet/${this.ident}/contact-info`, null, 'wallet/0'
        )
    }

    /**
     * Get payment requests for this user account (wallet)
     *
     * @param state - Array of states to filter (e.g. ["open"], ["paid", "refused"])
     *
     * @returns Array of PaymentRequest objects
     */
    public async getPaymentRequests(state: string[]): Promise<t.IPaymentRequest[]> {
        const requests = await this.lccApi.$get(
            '/payment_request/list-payment-requests',
            { state: state }
        )
        return requests.map((e: any) => new PaymentRequest(this.backends, this, e))
    }

    public async createPaymentRequest(
        requests: Array<{
            sender_wallet_uri: string
            receiver_wallet_uri: string
            amount: number
            message?: string
        }>
    ): Promise<number[]> {
        if (!this.isPaymentRequestAllowed) {
            throw new PermissionDenied(
                'Payment request creation is not allowed for this account'
            )
        }

        const res = await this.lccApi.$post(
            '/payment_request/create-payment-request',
            {
                currency_uri: this.parent.uri,
                creator_wallet_uri: this.internalId,
                requests: requests.map(req => ({
                    sender_wallet_uri: req.sender_wallet_uri,
                    receiver_wallet_uri: req.receiver_wallet_uri,
                    amount: req.amount,
                    message: req.message || null,
                })),
            }
        )
        if (!res || !Array.isArray(res)) {
            throw new Error('Failed to create payment request')
        }
        return res
    }

    public async getRecurrentContracts(state: string[]): Promise<t.IRecurrentContract[]> {
        const contracts = await this.lccApi.$get(
            '/payment_request_recurrent_contract/list-payment-request-recurrent-contracts',
            { state: state }
        )
        return contracts.map((e: any) => new RecurrentContract(this.backends, this, e))
    }

    public async createRecurrentContract(
        contracts: Array<{
            sender_wallet_uri: string
            receiver_wallet_uri: string
            amount: number
            message?: string
            date_start: string
            date_end?: string
            recurring_rule_type: t.RecurringRuleType
            recurring_interval: number
        }>
    ): Promise<number[]> {
        if (!this.isPaymentRequestAllowed) {
            throw new PermissionDenied(
                'Payment request creation is not allowed for this account'
            )
        }

        const res = await this.lccApi.$post(
            '/payment_request_recurrent_contract/create-payment-request-recurrent-contract',
            {
                currency_uri: this.parent.uri,
                creator_wallet_uri: this.internalId,
                contracts: contracts.map(contract => ({
                    sender_wallet_uri: contract.sender_wallet_uri,
                    receiver_wallet_uri: contract.receiver_wallet_uri,
                    amount: contract.amount,
                    message: contract.message || null,
                    date_start: contract.date_start,
                    date_end: contract.date_end || null,
                    recurring_rule_type: contract.recurring_rule_type,
                    recurring_interval: contract.recurring_interval,
                })),
            }
        )
        if (!res || !Array.isArray(res)) {
            throw new Error('Failed to create recurrent contract')
        }
        return res
    }

}


if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest

    /**
     * Specification: the server acts on the wallet named by the
     * caller header of the request, so listing, updating and
     * deleting calls name neither a wallet nor a currency in their
     * parameters.  Creating calls still tell which currency they
     * are about by sending, as ``currency_uri``, the currency URI
     * of the account's backend.  This must hold for any backend,
     * including those that implement nothing beyond the
     * ``UserAccount`` contract (as the Cyclos backend).
     */

    const CURRENCY_URI = 'cyclos://cyclos.example.com'

    /**
     * Account with only the members ``UserAccount`` requires, on a
     * backend whose currency URI is ``CURRENCY_URI``.  Requests sent
     * to the administrative backend are recorded on ``odoo``.
     */
    function makeAccount () {
        const odoo = {
            $get: vi.fn(async (): Promise<any> => []),
            $post: vi.fn(async (): Promise<any> => [1]),
            $delete: vi.fn(async (): Promise<any> => true),
        }
        const backend = {
            uri: CURRENCY_URI,
            internalId: 'cyclos:cyclos.example.com',
        }
        class MinimalUserAccount extends UserAccount {
            internalId = 'cyclos:cyclos.example.com:alice'
            ident = 'alice'
            async getAccounts () { return [] }
        }
        const account = new MinimalUserAccount(
            { odoo }, backend,
            { active: true, is_payment_request_allowed: true },
        )
        return { account, odoo }
    }

    function sentCurrencyUri (request: any) {
        return request.mock.calls[0][1].currency_uri
    }

    const paymentRequest = {
        sender_wallet_uri: 'cyclos:cyclos.example.com:alice',
        receiver_wallet_uri: 'cyclos:cyclos.example.com:bob',
        amount: 10,
    }

    /** Parameters and caller header of the only request sent. */
    function sent (request: any) {
        const [, params, opts] = request.mock.calls[0]
        return { params, caller: opts.headers['X-Lokapi-Caller-User-Uri'] }
    }

    describe('wallet of payment request calls', () => {

        it('is the caller when listing payment requests', async () => {
            const { account, odoo } = makeAccount()
            await account.getPaymentRequests(['open'])
            expect(sent(odoo.$get)).toEqual({
                params: { state: ['open'] }, caller: account.uri,
            })
        })

        it('is the caller when updating a payment request', async () => {
            const { account, odoo } = makeAccount()
            const request = new PaymentRequest({ odoo }, account, { id: 7 })
            await request.cancel()
            expect(sent(odoo.$post)).toEqual({
                params: {
                    payment_request_id: 7, status: 'cancelled', message: undefined,
                },
                caller: account.uri,
            })
        })

        it('is the caller when listing recurring payments', async () => {
            const { account, odoo } = makeAccount()
            await account.getRecurrentContracts(['open'])
            expect(sent(odoo.$get)).toEqual({
                params: { state: ['open'] }, caller: account.uri,
            })
        })

        it('is the caller when deleting a recurring payment', async () => {
            const { account, odoo } = makeAccount()
            const contract = new RecurrentContract({ odoo }, account, { id: 7 })
            await contract.delete()
            expect(sent(odoo.$delete)).toEqual({
                params: { payment_request_ids: [7] }, caller: account.uri,
            })
        })
    })

    describe('currency sent when creating payment requests', () => {

        it('is the backend currency URI when creating payment requests', async () => {
            const { account, odoo } = makeAccount()
            await account.createPaymentRequest([paymentRequest])
            expect(sentCurrencyUri(odoo.$post)).toBe(CURRENCY_URI)
        })

        it('is the backend currency URI when creating recurring payments', async () => {
            const { account, odoo } = makeAccount()
            await account.createRecurrentContract([{
                ...paymentRequest,
                date_start: '2026-11-01',
                recurring_rule_type: 'monthly' as t.RecurringRuleType,
                recurring_interval: 1,
            }])
            expect(sentCurrencyUri(odoo.$post)).toBe(CURRENCY_URI)
        })
    })

    describe('UserAccount recipient searches source wallet', () => {

        it('searches the recipients this account pays', async () => {
            const { account } = makeAccount()
            const backend = (account as any).parent
            backend.searchRecipients = vi.fn(async function * () { yield 'recipient' })

            const recipients = []
            for await (const recipient of account.searchRecipients('bob')) {
                recipients.push(recipient)
            }

            expect(recipients).toEqual(['recipient'])
            expect(backend.searchRecipients).toHaveBeenCalledWith('bob', account)
        })

        it('looks a recipient up paid from this account', async () => {
            const { account } = makeAccount()
            const backend = (account as any).parent
            backend.searchRecipientByUri = vi.fn(async () => 'recipient')

            expect(await account.searchRecipientByUri({ rp: 7, rpb: 'cyclos:bob' }))
                .toBe('recipient')
            expect(backend.searchRecipientByUri).toHaveBeenCalledWith(
                { rp: 7, rpb: 'cyclos:bob' }, account,
            )
        })

        it('gives the safe wallet recipient paid from this account', () => {
            const { account } = makeAccount()
            const backend = (account as any).parent
            backend.getSafeWalletRecipient = vi.fn(() => 'safe recipient')
            ;(account as any).jsonData.authorized_actions = ['reconvert']

            expect(account.safeWalletRecipient).toBe('safe recipient')
            expect(backend.getSafeWalletRecipient).toHaveBeenCalledWith(account)
        })

        it('gives no safe wallet recipient when this account may not reconvert', () => {
            const { account } = makeAccount()
            const backend = (account as any).parent
            backend.getSafeWalletRecipient = vi.fn(() => 'safe recipient')

            expect(account.safeWalletRecipient).toBeNull()
            expect(backend.getSafeWalletRecipient).not.toHaveBeenCalled()
        })

        it('binds all-recipient search results to this account', async () => {
            const { account } = makeAccount()
            const backend = (account as any).parent
            backend.makeRecipients = vi.fn(() => ['recipient'])
            Object.defineProperty(account, 'lccApi', {
                value: { $get: vi.fn(async () => ({ rows: [{ name: 'Bob' }] })) },
            })

            for await (const _recipient of account.searchAllRecipients('bob')) {}

            expect(backend.makeRecipients).toHaveBeenCalledWith({ name: 'Bob' }, account)
        })
    })

    describe('UserAccount wallet label', () => {

        it('exposes the wallet label, or null without one', () => {
            const { account } = makeAccount()
            expect(account.label).toBeNull()
            ;(account as any).jsonData.label = 'Shop'
            expect(account.label).toBe('Shop')
        })

        it('names the wallet and keeps the label returned by the server', async () => {
            const { account } = makeAccount()
            const $post = vi.fn(async () => ({ label: 'Shop' }))
            Object.defineProperty(account, 'lccApi', { value: { $post } })

            await account.setLabel('  Shop  ')

            expect($post).toHaveBeenCalledWith(
                '/wallet/alice/label', { label: 'Shop' }, 'wallet/0',
            )
            expect(account.label).toBe('Shop')
        })

        it('refuses an invalid name before any request', async () => {
            const { account } = makeAccount()
            const $post = vi.fn()
            Object.defineProperty(account, 'lccApi', { value: { $post } })

            for (const [label, reason] of [
                ['  ', 'required'], ['a/b', 'invalid-characters'],
                ['x'.repeat(31), 'too-long'],
            ]) {
                await expect(account.setLabel(label)).rejects.toMatchObject({
                    name: 'InvalidWalletLabel', reason,
                })
            }
            expect($post).not.toHaveBeenCalled()
        })

        it('turns a server refusal into InvalidWalletLabel', async () => {
            const { account } = makeAccount()
            const refusal = new httpRequestExc.HttpError(
                400, 'BAD REQUEST',
                JSON.stringify({ code: 400, description: '<p>[label-not-unique] Taken.</p>' }),
                null,
            )
            const other = new httpRequestExc.HttpError(500, 'ERROR', '{}', null)
            const $post = vi.fn()
                .mockRejectedValueOnce(refusal)
                .mockRejectedValueOnce(other)
            Object.defineProperty(account, 'lccApi', { value: { $post } })

            await expect(account.setLabel('Shop')).rejects.toBeInstanceOf(InvalidWalletLabel)
            await expect(account.setLabel('Shop')).rejects.toBe(other)
            expect(account.label).toBeNull()
        })
    })
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest
    function adminAccount () {
        const odoo = { $get: vi.fn(), $post: vi.fn() }
        const backend: any = {
            uri: 'comchain://Test', internalId: 'comchain:Test',
            makeRecipients: vi.fn((data, source) => [{ data, source }]),
            makeCreditRequest: vi.fn(async (data, source) => ({ data, source })),
            getUserAccountsWithRight: vi.fn(),
        }
        class AdminAccount extends UserAccount {
            ident = 'aaaa'
            internalId = 'comchain:aaaa'
            async getAccounts () { return [] }
        }
        const account = new AdminAccount({ odoo }, backend, {
            active: true, authorized_actions: ['activate', 'validate-credit-request'],
        })
        backend.getUserAccountsWithRight.mockResolvedValue([account])
        return { account, backend, odoo }
    }
    describe('admin lists bound to a wallet', () => {
        it('paginates pending wallets and binds each recipient to the selected admin', async () => {
            const { account, backend, odoo } = adminAccount()
            odoo.$get.mockResolvedValueOnce({ rows: Array.from({length: 30}, (_, id) => ({id})) })
                .mockResolvedValueOnce({ rows: [{id: 31}] })
            const result = await account.getStagingUserAccounts()
            expect(result).toHaveLength(31)
            expect(odoo.$get.mock.calls[1][1].offset).toBe(30)
            expect(odoo.$get.mock.calls[0][2].headers['X-Lokapi-Caller-User-Uri'])
                .toBe('comchain://Test/user/aaaa')
            expect(backend.makeRecipients).toHaveBeenLastCalledWith({id:31}, account)
        })
        it('binds credit requests to the issuer and rejects another currency', async () => {
            const { account, backend, odoo } = adminAccount()
            const row = { credit_id: 1, monujo_backend: ['comchain:Test', 'bbbb'] }
            odoo.$get.mockResolvedValue([row])
            await account.getCreditRequests()
            expect(backend.makeCreditRequest).toHaveBeenCalledWith({...row, explicit_issuer:true}, account)
            odoo.$get.mockResolvedValue([{...row, monujo_backend:['comchain:Other','bbbb']}])
            await expect(account.getCreditRequests()).rejects.toThrow('another currency')
        })
        it('refuses unauthorized wallets before any request', async () => {
            const { account, odoo } = adminAccount()
            ;(account as any).jsonData.authorized_actions = []
            await expect(account.getCreditRequests()).rejects.toThrow('cannot validate')
            await expect(account.getStagingUserAccounts()).rejects.toThrow('cannot validate')
            expect(odoo.$get).not.toHaveBeenCalled()
        })
        it('does not fall back after a permission error', async () => {
            const { account, odoo } = adminAccount()
            odoo.$get.mockRejectedValue(new httpRequestExc.HttpError(403, 'Forbidden', '', {}))
            await expect(account.getCreditRequests()).rejects.toThrow('Forbidden')
            expect(odoo.$get).toHaveBeenCalledTimes(1)
        })
        it('allows legacy discovery only with one eligible issuer', async () => {
            const { account, backend, odoo } = adminAccount()
            odoo.$get.mockRejectedValueOnce(new httpRequestExc.HttpError(404, 'Missing', '', {}))
                .mockResolvedValueOnce([{ credit_id: 1, monujo_backend:['comchain:Test','bbbb'] }])
            await account.getCreditRequests()
            expect(backend.makeCreditRequest.mock.calls[0][0].explicit_issuer).toBe(false)
            odoo.$get.mockRejectedValueOnce(new httpRequestExc.HttpError(404, 'Missing', '', {}))
            backend.getUserAccountsWithRight.mockResolvedValue([account, {}])
            await expect(account.getCreditRequests()).rejects.toThrow('Upgrade the server')
        })
        it('binds credit requests in error to the selected admin wallet', async () => {
            const { account, backend, odoo } = adminAccount()
            const row = { credit_id: 1, state: 'error', error_message: 'No gas',
                monujo_backend: ['comchain:Test', 'bbbb'] }
            odoo.$get.mockResolvedValue([row])
            expect(await account.getCreditRequestsInError()).toHaveLength(1)
            expect(odoo.$get.mock.calls[0][0]).toBe('/credit-request/in-error')
            expect(odoo.$get.mock.calls[0][2].headers['X-Lokapi-Caller-User-Uri'])
                .toBe('comchain://Test/user/aaaa')
            expect(backend.makeCreditRequest).toHaveBeenCalledWith({...row, explicit_issuer:true}, account)
            odoo.$get.mockResolvedValue([{...row, monujo_backend:['comchain:Other','bbbb']}])
            await expect(account.getCreditRequestsInError()).rejects.toThrow('another currency')
        })
        it('lists no credit request in error with a server that has no such list', async () => {
            const { account, odoo } = adminAccount()
            odoo.$get.mockRejectedValue(new httpRequestExc.HttpError(404, 'Missing', '', {}))
            expect(await account.getCreditRequestsInError()).toEqual([])
            odoo.$get.mockRejectedValue(new httpRequestExc.HttpError(403, 'Forbidden', '', {}))
            await expect(account.getCreditRequestsInError()).rejects.toThrow('Forbidden')
            ;(account as any).jsonData.authorized_actions = []
            await expect(account.getCreditRequestsInError()).rejects.toThrow('cannot validate')
        })
    })
}
