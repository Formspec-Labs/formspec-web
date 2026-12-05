import { jsx as _jsx } from "react/jsx-runtime";
const PATHS = {
    copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
    check: 'M3 8.5l3.5 3.5L13 4.5',
    close: 'M3 3l10 10M13 3L3 13',
};
/** Hidden from assistive tech: the adjacent text carries the meaning. */
export function LedgerGlyph({ name }) {
    return (_jsx("svg", { className: "formspec-ledger-glyph", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false", "data-glyph": name, children: _jsx("path", { d: PATHS[name] }) }));
}
