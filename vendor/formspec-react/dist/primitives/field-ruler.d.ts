import { type FieldRulerTick, type FieldRulerTickState } from '@formspec-org/layout';
export interface FieldRulerProps {
    ticks: readonly FieldRulerTick[];
    /** Replaces the generated spoken summary, e.g. to prefix the section name. */
    ariaLabel?: string;
    className?: string;
}
/** A row of ticks, one per line. `role="img"` with the full text equivalent from `summarizeFieldRuler`. */
export declare function FieldRuler({ ticks, ariaLabel, className }: FieldRulerProps): import("react/jsx-runtime").JSX.Element;
export interface FieldRulerLegendProps {
    /** Which states to explain, in canonical order by default. */
    states?: readonly FieldRulerTickState[];
    /** Replacement wording per state. */
    labels?: Partial<Record<FieldRulerTickState, string>>;
    className?: string;
}
/** A list pairing each tick shape with its words. The shapes are decorative here; the words are the content. */
export declare function FieldRulerLegend({ states, labels, className }: FieldRulerLegendProps): import("react/jsx-runtime").JSX.Element;
