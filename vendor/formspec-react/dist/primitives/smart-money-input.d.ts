/** @filedesc SmartMoneyInput: text amount entry that never refuses a keystroke and reads shorthand on blur. */
import React from 'react';
type NativeInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'value' | 'defaultValue' | 'onChange'>;
export interface SmartMoneyInputProps extends NativeInputProps {
    /** Controlled text. Omit for an uncontrolled input seeded by `defaultValue`. */
    value?: string;
    defaultValue?: string;
    /** Every keystroke, verbatim. Also called with the reformatted text after a readable blur. */
    onTextChange?: (text: string) => void;
    /** On blur: the amount as displayed (rounded to `decimals`) and its ledger text; `null` and `''` when cleared. */
    onParsedChange?: (value: number | null, formatted: string) => void;
    /** On blur, when the text can't be read. The text stays exactly as typed. */
    onUnreadable?: (raw: string, hint: string) => void;
    /** Currency or unit mark, attached to the control. Default `$`; `''` for none. */
    currencySymbol?: string;
    /** Default `prefix`; `suffix` suits `%` and units. */
    markPosition?: 'prefix' | 'suffix';
    /** Fixed decimals for the reformatted text. Default 0: whole units. */
    decimals?: number;
    locale?: string;
    allowNegative?: boolean;
    /** Extra class on the affixed control (e.g. a width class). */
    controlClassName?: string;
}
/**
 * `type="text"` with `inputMode="decimal"`: `type="number"` drops characters it dislikes and hides what was
 * typed. On blur `650k` becomes `650,000`; text that can't be read is kept verbatim, marked invalid, and
 * described by a plain sentence saying what would work (design-system §4.1, rule 5).
 */
export declare const SmartMoneyInput: React.ForwardRefExoticComponent<SmartMoneyInputProps & React.RefAttributes<HTMLInputElement>>;
export {};
