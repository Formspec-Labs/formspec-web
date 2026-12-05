/** @filedesc ChangeSlip: what just changed, with Undo; stays until dismissed or replaced, never on a timer. */
import React from 'react';
export interface ChangeSlipProps {
    /** `null` or empty hides the slip; its live region stays mounted so the next message is announced. */
    message: string | null;
    onUndo?: () => void;
    onDismiss?: () => void;
    /** Default `Undo`. */
    undoLabel?: string;
    /** Accessible name of the close button. Default `Dismiss`. */
    dismissLabel?: string;
    /** Where focus goes when Undo or Dismiss removes the slip (normally the control that changed); else the slip. */
    focusTargetRef?: React.RefObject<HTMLElement | null>;
    className?: string;
}
/**
 * Timed undo fails people who read slowly or use a switch (design-system §6), so there is no timer. On small
 * screens the slip sits above `--formspec-dock-clearance`, never on the bottom dock.
 */
export declare function ChangeSlip({ message, onUndo, onDismiss, undoLabel, dismissLabel, focusTargetRef, className, }: ChangeSlipProps): import("react/jsx-runtime").JSX.Element;
