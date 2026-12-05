import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
const COMPACT_NUMBER = /^[+−-]?\s*\p{Sc}?\s*\d+(?:[.,]\d+)*(?:\s*[%\p{Sc}])?$/u;
const COMPACT_DATE = /^(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})$/;
function fitsPair(value) {
    const text = value.trim();
    return text.length < 16 && (/^[-—–]?$/.test(text) || COMPACT_NUMBER.test(text) || COMPACT_DATE.test(text));
}
export function DiffTable({ caption, priorLabel, currentLabel, rows, className = '' }) {
    return (_jsxs("table", { className: `fs-surface-primitive fs-diff-table ${className}`, role: "table", children: [_jsx("caption", { children: caption }), _jsx("thead", { role: "rowgroup", children: _jsxs("tr", { role: "row", children: [_jsx("th", { role: "columnheader", scope: "col", children: "Line" }), _jsx("th", { role: "columnheader", scope: "col", children: priorLabel }), _jsx("th", { role: "columnheader", scope: "col", children: currentLabel }), _jsx("th", { role: "columnheader", scope: "col", children: "Note" })] }) }), _jsx("tbody", { role: "rowgroup", children: rows.map(({ id, line, prior, current, note }) => (_jsxs("tr", { role: "row", "data-diff-layout": fitsPair(prior) && fitsPair(current) ? 'pair' : 'stacked', children: [_jsx("th", { role: "rowheader", scope: "row", children: line }), _jsxs("td", { role: "cell", className: "fs-diff-table__prior", children: [_jsx("span", { className: "fs-diff-table__label", "aria-hidden": "true", children: priorLabel }), _jsx("del", { children: prior })] }), _jsxs("td", { role: "cell", children: [_jsx("span", { className: "fs-diff-table__label", "aria-hidden": "true", children: currentLabel }), _jsx("strong", { children: current })] }), _jsx("td", { role: "cell", className: "fs-diff-table__note", children: note })] }, id))) })] }));
}
