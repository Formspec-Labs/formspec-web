export interface ConsequencePillProps {
    /** e.g. `+1 line`, `−1 schedule`, `?1`. */
    label: string;
    /** The consequence now in effect: drawn in the brand colour. */
    active?: boolean;
    /** The effect depends on something else: dashed outline. */
    conditional?: boolean;
    title?: string;
    className?: string;
}
export declare function ConsequencePill({ label, active, conditional, title, className }: ConsequencePillProps): import("react/jsx-runtime").JSX.Element;
