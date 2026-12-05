import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
export function DependencyBadge({ toStart, toSubmit, className = '' }) {
    return (_jsxs("dl", { className: `fs-surface-primitive fs-dependency-badge ${className}`, children: [_jsxs("div", { children: [_jsx("dt", { children: "To start" }), _jsx("dd", { "data-ready": !toStart, children: toStart || 'Ready now' })] }), _jsxs("div", { children: [_jsx("dt", { children: "To submit" }), _jsx("dd", { "data-ready": !toSubmit, children: toSubmit || 'Ready now' })] })] }));
}
