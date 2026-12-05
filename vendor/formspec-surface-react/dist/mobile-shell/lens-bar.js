import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function LensBar({ lenses, selectedId, onSelectLens, ariaLabel = 'Show lines', className = '' }) {
    return (_jsx("div", { className: `fs-surface-primitive fs-lens-bar ${className}`, role: "group", "aria-label": ariaLabel, children: lenses.map(({ id, label, count }) => (_jsxs("button", { type: "button", "aria-pressed": id === selectedId, onClick: () => onSelectLens(id), children: [label, " ", _jsx("span", { children: count })] }, id))) }));
}
