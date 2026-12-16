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
