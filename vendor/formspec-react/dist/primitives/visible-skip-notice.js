import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
function parkedSentence(n) {
    return n === 1
        ? '1 draft answer is parked, not deleted, and comes back if that changes.'
        : `${n} draft answers are parked, not deleted, and come back if that changes.`;
}
export function VisibleSkipNotice({ heading, reason, parkedCount = 0, controlLabel, onJumpToControl, className }) {
    return (_jsxs("div", { className: className ? `formspec-skip-notice ${className}` : 'formspec-skip-notice', role: "note", children: [_jsxs("p", { className: "formspec-skip-notice__text", children: [_jsx("strong", { className: "formspec-skip-notice__heading", children: heading }), " ", reason, parkedCount > 0 && _jsxs(_Fragment, { children: [" ", parkedSentence(parkedCount)] })] }), onJumpToControl && controlLabel && (_jsx("button", { type: "button", className: "formspec-ledger-action", onClick: onJumpToControl, children: controlLabel }))] }));
}
