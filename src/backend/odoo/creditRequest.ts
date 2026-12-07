import { BridgeObject } from ".."


export default class CreditRequest extends BridgeObject {

    get issuerWallet() { return this.parent }

    get beneficiaryWallet() {
        return {
            uri: this.jsonData.odoo.wallet_uri,
            label: this.jsonData.odoo.wallet_label || null,
            ident: this.jsonData.odoo.monujo_backend?.[1],
        }
    }

    get amount() {
        return this.jsonData.odoo.amount.toString()
    }

    get date() {
        return new Date(1000 * this.jsonData.odoo.date)
    }

    get description() {
        return ""
    }

    get related() {
        return this.jsonData.odoo.name
    }

    get backendId() {
        return this.parent.uri
    }

    get paid() {
        return this.jsonData.odoo.paid
    }

    get isTopUp() {
        return true
    }

    /** Whether the credit of this paid top-up failed. */
    get isInError(): boolean {
        return this.jsonData.odoo.state === "error"
    }

    /** Reason of the failed credit, as the admin backend recorded it. */
    get errorMessage(): string | null {
        return this.jsonData.odoo.error_message || null
    }

    public async cancel() {
        // XXXvlab: yuck, there need to be a clean up and
        //   rationalisation of these backends and jsonData link
        //   madness

        const { order_id } = this.jsonData.odoo
        const res = await this.backends.odoo.$post(
            "/partner/remove-pending-topup",
            { order_id }
        )
        if (!res) {
            throw new Error(
                "Admin backend refused the removal of top-up request"
            )
        }
        return
    }

    get requester() {
        return this.jsonData.odoo.requester
    }
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect } = import.meta.vitest

    /** Top-up as the admin backend lists it for an admin wallet. */
    function makeRequest (row: any = {}) {
        return new CreditRequest({}, {}, { odoo: { credit_id: 7, ...row } })
    }

    describe("CreditRequest in error", () => {

        it("gives the reason of the failed credit", () => {
            const request = makeRequest({ state: "error", error_message: "No gas" })

            expect(request.isInError).toBe(true)
            expect(request.errorMessage).toBe("No gas")
        })

        it("is not in error in any other state", () => {
            const request = makeRequest({ state: "pending", error_message: "" })

            expect(request.isInError).toBe(false)
            expect(request.errorMessage).toBeNull()
        })
    })
}
