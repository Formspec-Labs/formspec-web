export type ReconciliationTone = 'default' | 'warning' | 'error' | 'success';
export interface ReconciliationRibbonItem {
    label: string;
    value: string;
    /** Colour follows the label's words (`Over the ceiling`), never replaces them. */
    tone?: ReconciliationTone;
}
export interface ReconciliationRibbonProps {
    items: ReadonlyArray<ReconciliationRibbonItem>;
    ariaLabel?: string;
    className?: string;
}
/** Polite live region. Each cell is atomic, so a changed figure is read with its label (`Entered so far, $724,000`). */
export declare function ReconciliationRibbon({ items, ariaLabel, className }: ReconciliationRibbonProps): import("react/jsx-runtime").JSX.Element;
