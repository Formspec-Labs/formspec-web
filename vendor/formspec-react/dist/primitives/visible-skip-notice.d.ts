export interface VisibleSkipNoticeProps {
    /** e.g. `Schedule B is skipped`. */
    heading: string;
    /** e.g. `because you answered No on line 11.` */
    reason: string;
    /** Draft answers under the skipped content: kept, and restored if the controlling answer changes. */
    parkedCount?: number;
    /** e.g. `Go to line 11`. Shown with `onJumpToControl`. */
    controlLabel?: string;
    onJumpToControl?: () => void;
    className?: string;
}
export declare function VisibleSkipNotice({ heading, reason, parkedCount, controlLabel, onJumpToControl, className }: VisibleSkipNoticeProps): import("react/jsx-runtime").JSX.Element;
