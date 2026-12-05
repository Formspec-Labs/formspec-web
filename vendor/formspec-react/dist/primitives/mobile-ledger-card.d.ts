/** @filedesc MobileLedgerCard: one schedule row as a full-width card with prior figure, entry, note and action. */
import React from 'react';
export type LedgerCardStatus = 'default' | 'warning' | 'error' | 'fixed';
export type LedgerVarianceTone = 'neutral' | 'warning' | 'error' | 'info';
export interface MobileLedgerCardProps {
    title: string;
    /** Reference or payee id, left of the prior figure. */
    subtitle?: string;
    /** e.g. `+62%`. */
    varianceLabel?: string;
    varianceTone?: LedgerVarianceTone;
    /** e.g. `Last year`; alone it can say `No prior year`. */
    priorLabel?: string;
    priorValue?: string;
    /** Warning and error add a status rule; fixed marks a row repaired while a flagged-only filter is on. */
    status?: LedgerCardStatus;
    /** The row's note. A fixed row with no note says `Fixed`. */
    message?: string;
    /** e.g. `Confirm figure`. */
    actionLabel?: string;
    onAction?: () => void;
    /** Defaults to the surrounding group depth. */
    headingLevel?: 2 | 3 | 4 | 5 | 6;
    /** The entry: a `<label>` and its control (e.g. `SmartMoneyInput`); laid out label-left, control-right. */
    children: React.ReactNode;
    className?: string;
}
export declare function MobileLedgerCard({ title, subtitle, varianceLabel, varianceTone, priorLabel, priorValue, status, message, actionLabel, onAction, headingLevel, children, className, }: MobileLedgerCardProps): import("react/jsx-runtime").JSX.Element;
