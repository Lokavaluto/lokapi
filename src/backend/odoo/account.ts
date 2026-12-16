import { BridgeObject } from '..'


export default abstract class Account extends BridgeObject {

    public async getPendingTopUp() {
        let requests = await this.backends.odoo.$get(
            '/partner/pending-topup', {
            backend_keys: [ this.parent.internalId ],
        })
        // Older administrative backends also return the pending top-ups
        // of the user's other wallets: keep this account's wallet ones.
        const walletIdent = this.parent.ident
        if (walletIdent) {
            const sameIdent = (ident: any) =>
                String(ident).toLowerCase() === String(walletIdent).toLowerCase()
            requests = requests.filter(
                (request: any) =>
                    !request.monujo_backend || sameIdent(request.monujo_backend[1]),
            )
        }
        return await Promise.all(
            requests.map((e: any) => this.parent.makeCreditRequest(e))
        )
    }
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect, vi } = import.meta.vitest

    class TestAccount extends Account {}

    /**
     * Account of wallet ``aaaa`` whose administrative backend answers
     * ``requests`` to the pending top-up request.
     */
    function makeAccount (requests: any[], walletIdent: string | null = 'aaaa') {
        const odoo = { $get: vi.fn(async () => requests) }
        const userAccount = {
            internalId: `comchain:${walletIdent}`,
            ident: walletIdent,
            makeCreditRequest: vi.fn(async (request: any) => request),
        }
        return new TestAccount({ odoo }, userAccount, {})
    }

    const topup = (id: number, walletIdent: string) => ({
        credit_id: id, monujo_backend: ['comchain:Test', walletIdent],
    })

    describe('Account.getPendingTopUp', () => {

        it("keeps only this account's wallet pending top-ups", async () => {
            const account = makeAccount([topup(1, 'aaaa'), topup(2, 'bbbb')])

            const topups = await account.getPendingTopUp()

            expect(topups.map((t: any) => t.credit_id)).toEqual([1])
        })

        it('compares wallet identifiers regardless of case', async () => {
            const account = makeAccount([topup(1, 'AAAA')])

            expect(await account.getPendingTopUp()).toHaveLength(1)
        })

        it('keeps all pending top-ups when the wallet identifier is unknown', async () => {
            const account = makeAccount([topup(1, 'aaaa'), topup(2, 'bbbb')], null)

            expect(await account.getPendingTopUp()).toHaveLength(2)
        })
    })
}
