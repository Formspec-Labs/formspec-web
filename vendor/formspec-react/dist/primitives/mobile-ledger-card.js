import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** @filedesc MobileLedgerCard: one schedule row as a full-width card with prior figure, entry, note and action. */
import { useId } from 'react';
import { useHeadingLevel } from '../heading-level';
import { LedgerGlyph } from './glyphs';
const STATUS_TONE = {
    default: undefined, warning: 'warning', error: 'error', fixed: 'success',
};
const BADGE = {
    neutral: 'formspec-badge--default', warning: 'formspec-badge--warning', error: 'formspec-badge--error', info: 'formspec-badge--info',
};
export function MobileLedgerCard({ title, subtitle, varianceLabel, varianceTone = 'neutral', priorLabel, priorValue, status = 'default', message, actionLabel, onAction, headingLevel, children, className, }) {
    const contextLevel = useHeadingLevel();
    const Heading = `h${headingLevel ?? contextLevel}`;
    const titleId = useId();
    const tone = STATUS_TONE[status];
    const note = message ?? (status === 'fixed' ? 'Fixed' : undefined);
    const prior = [priorLabel, priorValue].filter(Boolean).join(' ');
    return (_jsxs("article", { className: className ? `formspec-ledger-card ${className}` : 'formspec-ledger-card', "aria-labelledby": titleId, "data-status": status, "data-tone": tone, children: [_jsxs("div", { className: "formspec-ledger-card__head", children: [_jsx(Heading, { id: titleId, className: "formspec-ledger-card__title", children: title }), varianceLabel && _jsx("span", { className: `formspec-badge ${BADGE[varianceTone]}`, children: varianceLabel })] }), (subtitle || prior) && (_jsxs("p", { className: "formspec-ledger-card__meta", children: [_jsx("span", { children: subtitle }), _jsx("span", { children: prior })] })), _jsx("div", { className: "formspec-ledger-card__entry", children: children }), (note || (actionLabel && onAction)) && (_jsxs("div", { className: "formspec-ledger-card__foot", "data-tone": tone, children: [note && (_jsxs("p", { className: "formspec-ledger-card__message", children: [status === 'fixed' && _jsx(LedgerGlyph, { name: "check" }), note] })), actionLabel && onAction && (_jsx("button", { type: "button", className: "formspec-ledger-action", onClick: onAction, children: actionLabel }))] }))] }));
}
