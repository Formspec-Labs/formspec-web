import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { FieldRuler, FieldRulerLegend } from '@formspec-org/react';
import { useSheetSelection } from './sheet-selection.js';
export function SectionsSheetContent({ sections, currentSectionId, onSelectSection }) {
    const select = useSheetSelection();
    return (_jsxs("div", { className: "fs-surface-primitive fs-mobile-sheet__sections", children: [_jsx("ul", { className: "fs-mobile-sheet__rows", children: sections.map(({ id, title, ticks, answeredCount, totalCount }) => (_jsx("li", { children: _jsxs("button", { type: "button", className: "fs-mobile-sheet__row", "aria-current": id === currentSectionId ? 'true' : undefined, onClick: () => select(() => onSelectSection(id)), children: [_jsxs("span", { children: [_jsx("strong", { children: title }), _jsxs("small", { children: [answeredCount, totalCount === undefined ? '' : ` of ${totalCount}`, " answered"] })] }), _jsx(FieldRuler, { ticks: ticks, className: "fs-mobile-sheet__ruler" })] }) }, id))) }), _jsx(FieldRulerLegend, { className: "fs-mobile-sheet__legend" })] }));
}
export function FindingsSheetContent({ findings, onSelectFinding }) {
    const select = useSheetSelection();
    if (!findings.length)
        return _jsx("p", { className: "fs-mobile-sheet__empty", children: "No findings to review." });
    return (_jsx("ul", { className: "fs-surface-primitive fs-mobile-sheet__rows", children: findings.map(({ id, label, message, severity }) => (_jsx("li", { children: _jsxs("button", { type: "button", className: "fs-mobile-sheet__row", "data-tone": severity, onClick: () => select(() => onSelectFinding(id)), children: [_jsxs("span", { children: [_jsx("strong", { children: label }), _jsxs("small", { children: [severity === 'error' ? 'Error' : 'Warning', " \u2014 ", message] })] }), _jsx("span", { "aria-hidden": "true", children: "Go" })] }) }, JSON.stringify([id, severity, label, message])))) }));
}
