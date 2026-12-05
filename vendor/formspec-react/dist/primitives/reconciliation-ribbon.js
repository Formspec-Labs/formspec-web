import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Polite live region. Each cell is atomic, so a changed figure is read with its label (`Entered so far, $724,000`). */
export function ReconciliationRibbon({ items, ariaLabel, className }) {
    return (_jsx("div", { role: "group", "aria-label": ariaLabel, "aria-live": "polite", className: className, children: _jsx("dl", { className: "formspec-reconciliation-ribbon", children: items.map((item, i) => (_jsxs("div", { className: "formspec-reconciliation-ribbon__cell", "aria-atomic": "true", "data-tone": item.tone && item.tone !== 'default' ? item.tone : undefined, children: [_jsx("dt", { className: "formspec-reconciliation-ribbon__label", children: item.label }), _jsx("dd", { className: "formspec-reconciliation-ribbon__value", children: item.value })] }, i))) }) }));
}
