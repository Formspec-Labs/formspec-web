import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** @filedesc ChangeSlip: what just changed, with Undo; stays until dismissed or replaced, never on a timer. */
import { useRef } from 'react';
import { LedgerGlyph } from './glyphs';
import { useFocusRescue } from './use-focus-rescue';
/**
 * Timed undo fails people who read slowly or use a switch (design-system §6), so there is no timer. On small
 * screens the slip sits above `--formspec-dock-clearance`, never on the bottom dock.
 */
export function ChangeSlip({ message, onUndo, onDismiss, undoLabel = 'Undo', dismissLabel = 'Dismiss', focusTargetRef, className, }) {
    const root = useRef(null);
    const press = useFocusRescue(focusTargetRef, root);
    const open = message !== null && message !== '';
    // Only the message is the live region, so it is announced without the button names after it.
    return (_jsxs("div", { ref: root, tabIndex: -1, className: className ? `formspec-change-slip ${className}` : 'formspec-change-slip', "data-open": open || undefined, children: [_jsx("p", { className: "formspec-change-slip__message", role: "status", "aria-live": "polite", children: open ? message : '' }), open && onUndo && (_jsx("button", { type: "button", className: "formspec-ledger-action formspec-change-slip__action", onClick: press(onUndo), children: undoLabel })), open && onDismiss && (_jsx("button", { type: "button", className: "formspec-ledger-action formspec-change-slip__action", "aria-label": dismissLabel, onClick: press(onDismiss), children: _jsx(LedgerGlyph, { name: "close" }) }))] }));
}
