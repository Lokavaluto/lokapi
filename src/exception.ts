import type { WalletLabelError } from './walletLabel'


export class UrlFromWrongServer extends Error {
    constructor (message) {
        super(message)
        this.name = 'UrlFromWrongServer'
    }
}


export class UserAccountAlreadyExists extends Error {
    constructor (message) {
        super(message)
        this.name = 'UrlFromWrongServer'
    }
}


export class CurrencyNotAvailable extends Error {
    currency: string
    constructor (currency: string, message?: string) {
        super(message || `Currency "${currency}" is not available on this server`)
        this.name = 'CurrencyNotAvailable'
        this.currency = currency
    }
}


export class CurrencyMismatch extends Error {
    currency: string
    constructor (currency: string, message?: string) {
        super(message || `Wallet currency "${currency}" does not match the selected currency`)
        this.name = 'CurrencyMismatch'
        this.currency = currency
    }
}


export class TimeoutError extends Error {
    constructor (message) {
        super(message)
        this.name = 'TimeoutError'
    }
}


export class PermissionDenied extends Error {
    constructor (message) {
        super(message)
        this.name = 'PermissionDenied'
    }
}


export class InactiveAccount extends Error {
    constructor (message) {
        super(message)
        this.name = 'InactiveAccount'
    }
}


export class InvalidAmount extends Error {
    constructor (message: string) {
        super(message)
        this.name = 'InvalidAmount'
    }
}


export class NegativeAmount extends InvalidAmount {
    constructor (message: string) {
        super(message)
        this.name = 'NegativeAmount'
    }
}


export class NullAmount extends InvalidAmount {
    constructor (message: string) {
        super(message)
        this.name = 'NullAmount'
    }
}


export class RefusedAmount extends InvalidAmount {
    constructor (message: string) {
        super(message)
        this.name = 'RefusedAmount'
    }
}


export class InsufficientBalance extends Error {
    constructor (message: string) {
        super(message)
        this.name = 'Insufficientbalance'
    }
}

export class PaymentConfirmationMissing extends Error {
    constructor (message: string) {
        super(message)
        this.name = 'PaymentConfirmationMissing'
    }
}

export class BackendUnavailableTransient extends Error {
    constructor (message) {
        super(message)
        this.name = 'BackendUnavailableTransient'
    }
}

export class CanceledOperation extends Error {
    constructor (message) {
        super(message)
        this.name = 'CanceledOperation'
    }
}

// Payment exceptions

export class PrepareTransferError extends Error {
    constructor (message) {
        super(message)
        this.name = 'PrepareTransferError'
    }
}

export class PrepareTransferException extends PrepareTransferError {

    origException: Error

    constructor (message, origException?: Error) {
        super(message)
        this.name = 'PrepareTransferException'
        this.origException = origException
    }
}

export class PrepareTransferAmountError extends PrepareTransferError {
    constructor (message) {
        super(message)
        this.name = 'PrepareTransferAmountError'
    }
}

export class PrepareTransferInsufficientBalance extends PrepareTransferError {
    safeAmount: number
    constructor (message, safeAmount) {
        super(message)
        this.name = 'PrepareTransferInsufficientBalance'
        this.safeAmount = safeAmount
    }
}

export class PrepareTransferUnsafeBalance extends PrepareTransferError {
    realBal: number
    constructor (message, realBal) {
        super(message)
        this.name = 'PrepareTransferUnsafeBalance'
        this.realBal
    }
}

export class PrepareTransferUnsafeSplit extends PrepareTransferError {
    origException: Error
    safeAmount: string
    constructor (message, safeAmount, origException) {
        super(message)
        this.name = 'PrepareTransferUnsafeSplit'
        this.origException = origException
        this.safeAmount = safeAmount
    }
}

// Splitting exceptions

export class RecipientWouldHitCmHighLimit extends Error {
    safeAmount: number
    constructor (message, safeAmount) {
        super(message)
        this.name = 'RecipientWouldHitCmHighLimit'
        this.safeAmount = safeAmount
    }
}


// Invalid Json Data

export class InvalidJsonData extends Error {
    jsonData: any
    constructor (message, jsonData) {
        super(message)
        this.name = 'InvalidJsonData'
        this.jsonData = jsonData
    }
}


/** A wallet name was refused, locally or by the server. */
export class InvalidWalletLabel extends Error {
    reason: WalletLabelError
    constructor (reason: WalletLabelError, message?: string) {
        super(message || `Invalid wallet name (${reason})`)
        this.name = 'InvalidWalletLabel'
        this.reason = reason
    }
}
