import { BridgeObject } from ".."
import { t } from "../.."


export default class RecurrentContract extends BridgeObject {

    get isRecurrentContract() {
        return true
    }

    get id() {
        return this.jsonData.id
    }

    get amount(): string {
        return Number(this.jsonData.amount).toFixed(2)
    }

    get message(): string {
        return this.jsonData.message
    }

    get state(): string {
        return this.jsonData.state
    }

    get creatorWalletUri(): string {
        return this.jsonData.creator_wallet_uri
    }

    get creatorName(): string {
        return this.jsonData.creator_name
    }

    get date(): Date {
        return new Date(this.jsonData.create_date * 1000)
    }

    get isCreator(): boolean {
        return this.creatorWalletUri === this.parent.internalId
    }

    get senderWalletUri(): string {
        return this.jsonData.sender_wallet_uri
    }

    get senderName(): string {
        return this.jsonData.sender_name
    }

    get receiverWalletUri(): string {
        return this.jsonData.receiver_wallet_uri
    }

    get receiverName(): string {
        return this.jsonData.receiver_name
    }

    get isSender(): boolean {
        return this.senderWalletUri === this.parent.internalId
    }

    get isReceiver(): boolean {
        return this.receiverWalletUri === this.parent.internalId
    }

    get related(): string {
        if (this.isSender) {
            return this.receiverName || this.receiverWalletUri
        }
        return this.senderName || this.senderWalletUri
    }

    /**
     * Public names of the wallets of this recurring payment: a person can
     * have several wallets. ``null`` for a wallet without name, or
     * with a server that does not send them.
     */
    get creatorWalletLabel(): string | null {
        return this.jsonData.creator_wallet_label || null
    }

    get senderWalletLabel(): string | null {
        return this.jsonData.sender_wallet_label || null
    }

    get receiverWalletLabel(): string | null {
        return this.jsonData.receiver_wallet_label || null
    }

    /** Public name of the wallet of the other party (see ``related``). */
    get relatedWalletLabel(): string | null {
        return this.isSender ? this.receiverWalletLabel : this.senderWalletLabel
    }

    /**
     * Whether the owner of the wallet has several wallets in this
     * currency: an application then names the wallet next to its owner,
     * and shows the owner alone otherwise. ``false`` with a server that
     * does not tell.
     */
    get senderWalletHasSiblings(): boolean {
        return this.jsonData.sender_wallet_has_siblings === true
    }

    get receiverWalletHasSiblings(): boolean {
        return this.jsonData.receiver_wallet_has_siblings === true
    }

    get description(): string {
        return this.message
    }

    get dateStart(): string | null {
        return this.jsonData.date_start
    }

    get dateEnd(): string | null {
        return this.jsonData.date_end
    }

    get recurringRuleType(): t.RecurringRuleType {
        return this.jsonData.recurring_rule_type
    }

    get recurringInterval(): number {
        return this.jsonData.recurring_interval
    }

    get nextExecutionDate(): string | null {
        return this.jsonData.recurring_next_date
    }

    public async delete(): Promise<boolean> {
        const res = await this.parent.lccApi.$delete(
            "/payment_request_recurrent_contract/delete-payment-request-recurrent-contracts",
            {
                payment_request_ids: [this.id],
            }
        )
        return res === true
    }
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect } = import.meta.vitest

    const makeRecurrentContract = (data: any) => new RecurrentContract(
        {}, { internalId: 'comchain:aaaa' }, {
            creator_wallet_uri: 'comchain:aaaa',
            sender_wallet_uri: 'comchain:bbbb',
            receiver_wallet_uri: 'comchain:aaaa',
            ...data,
        },
    )

    describe('RecurrentContract wallet names', () => {

        it('exposes the public names of the wallets', () => {
            const record = makeRecurrentContract({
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
            expect(makeRecurrentContract(labels).relatedWalletLabel).toBe('Home')
            // Paid by the wallet of the user
            expect(makeRecurrentContract({
                ...labels,
                sender_wallet_uri: 'comchain:aaaa',
                receiver_wallet_uri: 'comchain:bbbb',
            }).relatedWalletLabel).toBe('Shop')
        })

        it('has no name for an unnamed wallet or an older server', () => {
            expect(makeRecurrentContract({ sender_wallet_label: '' }).senderWalletLabel).toBeNull()
            const record = makeRecurrentContract({})
            expect(record.creatorWalletLabel).toBeNull()
            expect(record.senderWalletLabel).toBeNull()
            expect(record.receiverWalletLabel).toBeNull()
            expect(record.relatedWalletLabel).toBeNull()
        })

        it('tells which owners have several wallets', () => {
            const record = makeRecurrentContract({
                sender_wallet_has_siblings: true,
                receiver_wallet_has_siblings: false,
            })
            expect(record.senderWalletHasSiblings).toBe(true)
            expect(record.receiverWalletHasSiblings).toBe(false)
            // An older server does not tell
            expect(makeRecurrentContract({}).senderWalletHasSiblings).toBe(false)
            expect(makeRecurrentContract({}).receiverWalletHasSiblings).toBe(false)
        })
    })
}
