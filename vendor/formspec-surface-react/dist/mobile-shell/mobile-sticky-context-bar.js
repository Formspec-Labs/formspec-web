import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { FieldRuler } from '@formspec-org/react';
export function MobileStickyContextBar({ sectionTitle, ticks, saveState, onSectionClick, className = '', }) {
    return (_jsxs("div", { className: `fs-surface-primitive fs-mobile-context ${className}`, children: [onSectionClick ? (_jsx("button", { type: "button", className: "fs-mobile-context__title", title: sectionTitle, "aria-haspopup": "dialog", onClick: onSectionClick, children: sectionTitle })) : (_jsx("span", { className: "fs-mobile-context__title", title: sectionTitle, children: sectionTitle })), ticks && _jsx(FieldRuler, { ticks: ticks, className: "fs-mobile-context__ruler" }), _jsx("span", { className: "fs-mobile-context__save", role: "status", "aria-live": "polite", "aria-atomic": "true", "data-tone": saveState ? saveState.tone ?? 'saved' : undefined, title: saveState?.label, children: saveState?.label })] }));
}
