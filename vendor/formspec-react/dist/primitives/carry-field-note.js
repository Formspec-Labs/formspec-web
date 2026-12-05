import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** @filedesc CarryFieldNote: says where a carried answer came from, confirms or restores it, and keeps focus. */
import { useRef } from 'react';
import { LedgerGlyph } from './glyphs';
import { useFocusRescue } from './use-focus-rescue';
/**
 * The note under a carried field. Carry ink is never the only signal: the copy glyph and a sentence are always
 * rendered, so it stays distinct from a blue tenant brand. When an action removes the button that was pressed,
 * focus moves to `focusTargetRef` instead of falling to the page (design-system §4.4).
 */
export function CarryFieldNote({ status, sourceLabel, priorValue, onConfirm, onRestoreSource, focusTargetRef, confirmLabel = 'Still correct', restoreLabel = 'Use source', confirmedLabel = 'confirmed by you', priorLabel = 'Prior', id, className, }) {
    const root = useRef(null);
    const press = useFocusRescue(focusTargetRef, root);
    let text = sourceLabel;
    let action = null;
    if (status === 'carried' && onConfirm) {
        action = (_jsx("button", { type: "button", className: "formspec-ledger-action", onClick: press(onConfirm), children: confirmLabel }, "confirm"));
    }
    else if (status === 'confirmed') {
        text = `${sourceLabel}, ${confirmedLabel}`;
    }
    else if (status === 'overridden') {
        if (priorValue !== undefined && priorValue !== '')
            text = `${priorLabel}: ${priorValue}`;
        if (onRestoreSource) {
            action = (_jsx("button", { type: "button", className: "formspec-ledger-action", onClick: press(onRestoreSource), children: restoreLabel }, "restore"));
        }
    }
    return (_jsxs("div", { ref: root, tabIndex: -1, id: id, className: className ? `formspec-carry-note ${className}` : 'formspec-carry-note', "data-status": status, children: [_jsxs("span", { className: "formspec-carry-note__source", children: [_jsx(LedgerGlyph, { name: "copy" }), _jsx("span", { children: text })] }), action] }));
}
