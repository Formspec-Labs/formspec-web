/** @filedesc Reads typed amounts (commas, currency, accounting negatives, k/m/b) without refusing what it can't. */
export interface ShorthandNumberOptions {
    /** Currency or unit mark to strip before or after the figure. Default `$`. */
    currencySymbol?: string;
    /** BCP 47 locale whose grouping and decimal separators are read. Default `en-US`. */
    locale?: string;
    /** Accept `-1200`, `−1200` and `(1,200)`. Default `true`. */
    allowNegative?: boolean;
}
export type ShorthandNumberResult = {
    ok: true;
    raw: string;
    value: number;
}
/** `raw` is the user's text, verbatim; the UI keeps it and shows `hint`. `hint` is empty when `empty`. */
 | {
    ok: false;
    raw: string;
    empty: boolean;
    hint: string;
};
export interface FormatLedgerNumberOptions {
    /** Fixed fraction digits. Default 0: whole units. */
    decimals?: number;
    /** BCP 47 locale for separators. Default `en-US`. */
    locale?: string;
}
/**
 * Parse what a person typed into an amount field. Accepts `185000`, `185,000`, `185 000`, `$185,000`, `650k`,
 * `1.1m`, `(1,200)`, `-1200`. Refuses anything it would have to guess at (`abt 70`, `12k3`, `1 5`, `1,5` in an
 * en locale), so the caller keeps the text exactly as typed and shows `hint`. Grouping, by mark or by spaces,
 * must be exactly the locale's own: a misplaced separator is more likely a decimal mark from another locale or
 * two numbers run together than a typo, and reading it either way would be silent.
 */
export declare function parseShorthandNumber(raw: string, options?: ShorthandNumberOptions): ShorthandNumberResult;
/** Whole-unit (or fixed-decimal) figure in the locale's grouping and Western digits, e.g. `185,000`, `1,200.50`. */
export declare function formatLedgerNumber(value: number, options?: FormatLedgerNumberOptions): string;
/**
 * A value as the ledger shows it: rounded to `decimals` by the same formatter that writes the text, then read
 * back, so the number a host stores and the figure a person sees can never disagree (`0.49` at 0 decimals is
 * `0` both ways), and formatting it again changes nothing. A value that rounds to zero is written `0`, not `-0`.
 */
export declare function ledgerFigure(value: number, options?: FormatLedgerNumberOptions): {
    value: number;
    text: string;
};
