/**
 * Wallet name rules, shared by LokAPI, its backends and the apps.
 *
 * Odoo applies the same rules (``res.wallet._check_label``) and also
 * checks that a person does not use one name twice in a currency; keep
 * both sides and their test lists in line.
 */

export const MAX_WALLET_LABEL_LENGTH = 30

/**
 * Letters and digits (any script), with spaces, hyphens and apostrophes
 * between them: a name starts and ends with a letter or a digit.
 */
const WALLET_LABEL_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N} '-]*[\p{L}\p{N}])?$/u

export type WalletLabelError =
    | 'required'
    | 'too-long'
    | 'invalid-characters'
    | 'not-unique'


/**
 * Return the name as it is stored: Unicode NFC, trimmed, every run of
 * whitespace replaced by one space. The typographic apostrophe typed by
 * phone keyboards becomes a plain one, so that both spellings are one name.
 */
export function normalizeWalletLabel (label: string): string {
    return (label || '').normalize('NFC').replace(/\u2019/g, "'")
        .trim().split(/\s+/).join(' ')
}


/**
 * Return why a name is refused, or ``null`` when its format is valid.
 *
 * The name is normalised first. Uniqueness, among the wallets a person
 * has in one currency, is not checked here: only the server knows them
 * all.
 */
export function checkWalletLabelFormat (label: string): WalletLabelError | null {
    const normalized = normalizeWalletLabel(label)
    if (!normalized) return 'required'
    if ([...normalized].length > MAX_WALLET_LABEL_LENGTH) return 'too-long'
    if (!WALLET_LABEL_PATTERN.test(normalized)) return 'invalid-characters'
    return null
}


/**
 * Return the reason given by the server when it refuses a wallet name, or
 * ``null`` for any other error. Odoo starts these messages with a code
 * such as ``[label-not-unique]``.
 */
export function walletLabelErrorFromResponse (err: any): WalletLabelError | null {
    if (err?.code !== 400 || typeof err?.data !== 'string') return null
    const match = /\[label-(required|too-long|invalid-characters|not-unique)\]/
        .exec(err.data)
    return match ? (match[1] as WalletLabelError) : null
}


/* @skip-prod-transpilation */
if (import.meta.vitest) {
    const { describe, it, expect } = import.meta.vitest

    describe('normalizeWalletLabel', () => {
        it.each([
            ['  Shop   One ', 'Shop One'],
            ['Shop\tOne', 'Shop One'],
            ['Cafe\u0301', 'Caf\u00e9'],
            ['L\u2019atelier', "L'atelier"],
            ['   ', ''],
            ['', ''],
        ])('stores %j as %j', (written, stored) => {
            expect(normalizeWalletLabel(written)).toBe(stored)
        })
    })

    describe('checkWalletLabelFormat', () => {
        it.each([
            'Shop', 'Caf\u00e9 2', 'Boutique \u00c9t\u00e9', 'Wallet 12',
            '\u041c\u0430\u0433\u0430\u0437\u0438\u043d', 'x'.repeat(30),
            'a-b', "L'atelier", 'Caf\u00e9-librairie', 'Shop - Paris', "Jo's 2",
            '  Shop   One ', 'Cafe\u0301', 'L\u2019atelier',
        ])('accepts %j', (label) => {
            expect(checkWalletLabelFormat(label)).toBeNull()
        })

        it.each([
            'a/b', 'a\\b', 'a_b', 'a"b', 'shop!', 'a.b', 'a,b', 'a@b',
            'a#b', 'a&b', '(a)', 'shop \u{1f600}', '-shop', 'shop-',
            "'shop", "shop'", '-', "'", 'a\u2013b', 'a`b',
        ])('refuses the characters of %j', (label) => {
            expect(checkWalletLabelFormat(label)).toBe('invalid-characters')
        })

        it('reads the reason of a server refusal', () => {
            const refusal = (code: number, description: string) => ({
                code, data: JSON.stringify({ code, description }),
            })
            expect(walletLabelErrorFromResponse(refusal(
                400, '<p>[label-not-unique] The owner already has a wallet named &#x27;Shop&#x27;.</p>',
            ))).toBe('not-unique')
            expect(walletLabelErrorFromResponse(refusal(400, '<p>Other</p>'))).toBeNull()
            expect(walletLabelErrorFromResponse(refusal(403, '[label-required]'))).toBeNull()
            expect(walletLabelErrorFromResponse(new Error('[label-required]'))).toBeNull()
        })

        it('refuses empty and over-long names', () => {
            expect(checkWalletLabelFormat('')).toBe('required')
            expect(checkWalletLabelFormat('   ')).toBe('required')
            expect(checkWalletLabelFormat('x'.repeat(31))).toBe('too-long')
            expect(checkWalletLabelFormat('\u00e9'.repeat(30))).toBeNull()
        })
    })
}
