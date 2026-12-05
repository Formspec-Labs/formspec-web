/** @filedesc Separate start and submit prerequisites, in the same order every time. */
export interface DependencyBadgeProps {
    /** Omit a prerequisite when that step is ready now. */
    toStart?: string | null;
    toSubmit?: string | null;
    className?: string;
}
export declare function DependencyBadge({ toStart, toSubmit, className }: DependencyBadgeProps): import("react/jsx-runtime").JSX.Element;
