/** @filedesc Field Ruler states, spoken summaries, and a bridge from aggregate progress counts to ruler ticks. */
import type { ProgressCounts } from './form-progress.js';
/** One line's status. Each state has its own shape in the rendered ruler, so none relies on colour. */
export type FieldRulerTickState = 'answered' | 'carried' | 'open' | 'optional' | 'warning' | 'error' | 'skipped';
export interface FieldRulerTick {
    id?: string;
    state: FieldRulerTickState;
    label?: string;
}
export interface FieldRulerSummary {
    total: number;
    counts: Record<FieldRulerTickState, number>;
    /** Text equivalent for `aria-label`, e.g. `5 lines: 2 answered, 2 carried not yet confirmed, 1 needs fixing`. */
    label: string;
}
/** Canonical order: summaries, legends and aggregate tick runs all list states this way. */
export declare const FIELD_RULER_TICK_STATES: readonly FieldRulerTickState[];
/** Legend wording per state (sentence case, design-system §4.3). */
export declare const FIELD_RULER_STATE_LABELS: Readonly<Record<FieldRulerTickState, string>>;
/** Count ticks per state and phrase them for a screen reader. One pass over `ticks`. */
export declare function summarizeFieldRuler(ticks: readonly FieldRulerTick[]): FieldRulerSummary;
/**
 * Approximate one tick per editable line from aggregate {@link ProgressCounts}, for hosts that have counts but
 * not per-line state. The counts cannot say which line a finding sits on, so the split is a deliberate guess:
 *
 * - Errors are drawn from required-open lines first: a blank required line that has been surfaced is counted
 *   in both `missing` and `toFix`, and drawing it twice would invent a line. Then from answered, then optional.
 * - Warnings are drawn from answered lines first (a warning is about a value), then optional, then open.
 *
 * The tick count is exact (one per editable line). Error and warning ticks are an upper bound: `toFix` and
 * `toCheck` count findings, not lines, and a finding can be form-level, sit on a read-only line, or share a line
 * with another, so a line can be shown flagged when its finding lives elsewhere. Read-only lines (`prefilled`,
 * `missingReadonly`) are outside `total` and get no tick; carried and skipped never appear, because the counts
 * do not track them. Hosts that know per-line state should pass those ticks instead.
 */
export declare function fieldRulerTicksFromProgress(counts: ProgressCounts): FieldRulerTick[];
