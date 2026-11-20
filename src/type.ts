import { t as httpRequestType } from '@0k/types-request'



export type UrlParts = {
    protocol: string
    host: string
    port: number
    path: string
}


export type Base64Encode = (s: string) => string


export type restMethod = (
    path: string,
    data?: any,
    headers?: any,
    responseHeaders?: {[k: string]: any}
) => any


export interface JsonData {
    [index: string]: boolean | string | number | JsonData | JsonData[]
}


export type HttpOpts = {
    method: httpRequestType.httpMethod
    headers?: {}
    data?: JsonData | [string, JsonData][]
    responseHeaders?: {[k: string]: any}
}


export interface IPersistentStore {
    get(key: string, defaultValue?: string): string
    set(key: string, value: string): void
    del(key: string): void
}


export interface IBackend {
    [index: string]: any
}


/**
 * Bridge objects represent object in one or multiple
 * backends.
 */

export interface IBridge {
}


export interface ITransaction extends IBridge {
    amount: string      // Don't want fancy rounding issues
    currency: string
    date: Date
    description: string
    id: string
    related: string
    /** Public name of the wallet of the other party, when it has one. */
    readonly relatedWalletLabel?: string | null
    /** Whether the owner of that wallet has several in this currency. */
    readonly relatedWalletHasSiblings?: boolean
}


export interface ICreditRequest extends ITransaction {}


export interface IPaymentRequest extends IBridge {
    id: number
    amount: string
    message: string
    state: string
    creatorWalletUri: string
    senderWalletUri: string
    receiverWalletUri: string
    readonly creatorWalletLabel?: string | null
    readonly senderWalletLabel?: string | null
    readonly receiverWalletLabel?: string | null
    readonly senderWalletHasSiblings?: boolean
    readonly receiverWalletHasSiblings?: boolean
    readonly relatedWalletLabel?: string | null

    cancel(): Promise<void>
    refuse(reason: string): Promise<void>
    markAsPaid(txId: string): Promise<void>
}


export type RecurringRuleType = 'daily' | 'weekly' | 'monthly' | 'yearly'


export interface IRecurrentContract extends IBridge {
    id: number
    amount: string
    message: string
    state: string
    creatorWalletUri: string
    senderWalletUri: string
    receiverWalletUri: string
    readonly creatorWalletLabel?: string | null
    readonly senderWalletLabel?: string | null
    readonly receiverWalletLabel?: string | null
    readonly senderWalletHasSiblings?: boolean
    readonly receiverWalletHasSiblings?: boolean
    readonly relatedWalletLabel?: string | null
    dateStart: string | null
    dateEnd: string | null
    recurringRuleType: RecurringRuleType
    recurringInterval: number
    nextExecutionDate: string | null

    delete(): Promise<boolean>
}


export interface IContact extends IBridge {

    /**
     * Odoo partner fields
     */

    id: number
    name: string
    email: string
    is_favorite: boolean
    is_company: boolean
    mobile: string
    phone: string
    street: string
    street2: string
    zip: string

    setFavorite(): Promise<void>
    unsetFavorite(): Promise<void>
    toggleFavorite(): Promise<void>

}


export interface IRecipient extends IContact {
    readonly walletLabel?: string | null
    readonly hasSiblingWallets?: boolean
    prepareTransfer(
        amount: string,
        senderMemo: string,
        recipientMemo: string,
        signal: AbortSignal,
    ): Promise<ITransaction[]>
    isWalletDesignatedBy(walletRef: string): boolean
}


export interface IAccount extends IBridge {

    getBalance(): Promise<string>
    getSymbol(): Promise<string>

    prepareTransfer(
        recipient: IRecipient,
        amount: string,
        senderMemo: string,
        recipientMemo: string,
        signal: AbortSignal,
    ): Promise<ITransaction[]>
}


export interface ITransactionOptions {
    dateBegin?: Date
    dateEnd?: Date
    order?: Array<string>
}
