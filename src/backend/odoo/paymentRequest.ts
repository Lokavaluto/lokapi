import { BridgeObject } from ".."


export default class PaymentRequest extends BridgeObject {

    get isPaymentRequest() {
        return true
    }

    get id() {
        return this.jsonData.id
    }

    get amount() {
        // Format amount with 2 decimal places (e.g., 40 -> "40.00")
        return Number(this.jsonData.amount).toFixed(2)
    }

    get message() {
        return this.jsonData.message
    }

    get state() {
        return this.jsonData.state
    }

    get creatorWalletUri() {
        return this.jsonData.creator_wallet_uri
    }

    get creatorName() {
        return this.jsonData.creator_name
    }

    get date() {
        return new Date(this.jsonData.create_date * 1000)
    }

    get isCreator() {
        return this.creatorWalletUri === this.parent.internalId
    }

    get senderWalletUri() {
        return this.jsonData.sender_wallet_uri
    }

    get receiverWalletUri() {
        return this.jsonData.receiver_wallet_uri
    }

    get isSender() {
        return this.senderWalletUri === this.parent.internalId
    }

    get isReceiver() {
        return this.receiverWalletUri === this.parent.internalId
    }

    get related() {
        // Si je suis le sender, afficher le receiver, sinon afficher le sender
        if (this.isSender) {
            return this.jsonData.receiver_name || this.receiverWalletUri
        }
        return this.jsonData.sender_name || this.senderWalletUri
    }

    /**
     * Public names of the wallets of this payment request: a person can
     * have several wallets. ``null`` for a wallet without name, or
     * with a server that does not send them.
     */
    get creatorWalletLabel() {
        return this.jsonData.creator_wallet_label || null
    }

    get senderWalletLabel() {
        return this.jsonData.sender_wallet_label || null
    }

    get receiverWalletLabel() {
        return this.jsonData.receiver_wallet_label || null
    }

    /** Public name of the wallet of the other party (see ``related``). */
    get relatedWalletLabel() {
        return this.isSender ? this.receiverWalletLabel : this.senderWalletLabel
    }

    /**
     * Whether the owner of the wallet has several wallets in this
     * currency: an application then names the wallet next to its owner,
     * and shows the owner alone otherwise. ``false`` with a server that
     * does not tell.
     */
    get senderWalletHasSiblings() {
        return this.jsonData.sender_wallet_has_siblings === true
    }

    get receiverWalletHasSiblings() {
        return this.jsonData.receiver_wallet_has_siblings === true
    }

    get description() {
        return this.message
    }

    public async cancel(reason?: string) {
        return this._updateStatus("cancelled", reason)
    }

    public async refuse(reason: string) {
        return this._updateStatus("refused", reason)
    }

    public async markAsPaid(txId: string) {
        return this._updateStatus("paid", txId)
    }

    private async _updateStatus(status: string, message?: string) {
        const res = await this.parent.lccApi.$post(
            "/payment_request/update-payment-request",
            {
                payment_request_id: this.id,
                status,
                message,
            }
        )
        if (!res) {
            throw new Error(
                `Failed to update payment request status to ${status}`
            )
        }
        return
    }
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect } = import.meta.vitest

    const makePaymentRequest = (data: any) => new PaymentRequest(
        {}, { internalId: 'comchain:aaaa' }, {
            creator_wallet_uri: 'comchain:aaaa',
            sender_wallet_uri: 'comchain:bbbb',
            receiver_wallet_uri: 'comchain:aaaa',
            ...data,
        },
    )

    describe('PaymentRequest wallet names', () => {

        it('exposes the public names of the wallets', () => {
            const record = makePaymentRequest({
                creator_wallet_label: 'Shop',
                sender_wallet_label: 'Home',
                receiver_wallet_label: 'Shop',
            })
            expect(record.creatorWalletLabel).toBe('Shop')
            expect(record.senderWalletLabel).toBe('Home')
            expect(record.receiverWalletLabel).toBe('Shop')
        })

        it('names the wallet of the other party', () => {
            const labels = {
                sender_wallet_label: 'Home', receiver_wallet_label: 'Shop',
            }
            // Received by the wallet of the user: the other party pays
            expect(makePaymentRequest(labels).relatedWalletLabel).toBe('Home')
            // Paid by the wallet of the user
            expect(makePaymentRequest({
                ...labels,
                sender_wallet_uri: 'comchain:aaaa',
                receiver_wallet_uri: 'comchain:bbbb',
            }).relatedWalletLabel).toBe('Shop')
        })

        it('has no name for an unnamed wallet or an older server', () => {
            expect(makePaymentRequest({ sender_wallet_label: '' }).senderWalletLabel).toBeNull()
            const record = makePaymentRequest({})
            expect(record.creatorWalletLabel).toBeNull()
            expect(record.senderWalletLabel).toBeNull()
            expect(record.receiverWalletLabel).toBeNull()
            expect(record.relatedWalletLabel).toBeNull()
        })

        it('tells which owners have several wallets', () => {
            const record = makePaymentRequest({
                sender_wallet_has_siblings: true,
                receiver_wallet_has_siblings: false,
            })
            expect(record.senderWalletHasSiblings).toBe(true)
            expect(record.receiverWalletHasSiblings).toBe(false)
            // An older server does not tell
            expect(makePaymentRequest({}).senderWalletHasSiblings).toBe(false)
            expect(makePaymentRequest({}).receiverWalletHasSiblings).toBe(false)
        })
    })
}
