/** @filedesc A revision comparison that preserves table headers in its mobile ledger layout. */
export interface DiffTableRow {
    id: string;
    line: string;
    prior: string;
    current: string;
    note?: string;
}
export interface DiffTableProps {
    caption: string;
    priorLabel: string;
    currentLabel: string;
    rows: readonly DiffTableRow[];
    className?: string;
}
export declare function DiffTable({ caption, priorLabel, currentLabel, rows, className }: DiffTableProps): import("react/jsx-runtime").JSX.Element;
