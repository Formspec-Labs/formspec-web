'use client';
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/** @filedesc Display-category LayoutNode rendering (Text, DataTable, Summary, etc.). */
import { jsonValueText, clampJsonNumber } from '@formspec-org/engine/render';
import { useCallback, useMemo, useState } from 'react';
import { computed, signal as createSignal } from '@preact/signals-core';
import { formatExactCurrency } from './defaults/fields/controls/currency-format';
import { useChromeText } from './use-chrome-text';
import { useFormspecContext, findItemByKey } from './context.js';
import { useSignal } from './use-signal';
import { useNativeSelect } from './use-native-select';
import { useRepeatAffordances } from './use-repeat-affordances';
import { ValidationSummary } from './validation-summary';
import { DividerLayout } from './defaults/layout/default-layout';
import { generationNeedAnchors, needTraceAttrs, projectionMetadataAttrs, } from './projection-metadata.js';
import { marked } from 'marked';
const ALLOWED_LINK_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);
const NAMED_URL_ENTITIES = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    colon: ':',
    tab: '\t',
    newline: '\n',
    nbsp: ' ',
};
function escapeHtml(value) {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function escapeAngleBrackets(value) {
    return value.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function decodeHtmlEntitiesForUrl(value) {
    return value.replace(/&(?:#x([0-9a-f]+)|#([0-9]+)|([a-z]+));?/gi, (match, hex, dec, name) => {
        if (hex !== undefined) {
            const cp = Number.parseInt(hex, 16);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        }
        if (dec !== undefined) {
            const cp = Number.parseInt(dec, 10);
            return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
        }
        const key = String(name).toLowerCase();
        return key in NAMED_URL_ENTITIES ? NAMED_URL_ENTITIES[key] : match;
    });
}
function sanitizeLinkHref(rawHref) {
    if (!rawHref)
        return null;
    const decoded = decodeHtmlEntitiesForUrl(rawHref).trim();
    if (!decoded)
        return null;
    // eslint-disable-next-line no-control-regex
    const normalized = decoded.replace(/[\u0000-\u0020\u007f]+/g, '');
    if (!normalized || normalized.startsWith('//'))
        return null;
    const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(normalized);
    if (schemeMatch) {
        if (!ALLOWED_LINK_SCHEMES.has(schemeMatch[1].toLowerCase()))
            return null;
    }
    else if (/^[^/?#]*:/.test(normalized)) {
        return null;
    }
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(decoded))
        return null;
    return decoded;
}
function extractCodespanText(token) {
    const raw = token.raw;
    const fenceMatch = /^(`+)([\s\S]*?)\1$/.exec(raw);
    if (!fenceMatch)
        return token.text;
    let body = fenceMatch[2].replace(/\n/g, ' ');
    if (body.length >= 2 && body.startsWith(' ') && body.endsWith(' ') && /[^ ]/.test(body)) {
        body = body.slice(1, -1);
    }
    return body;
}
function renderSafeInlineTokens(tokens) {
    if (!tokens || tokens.length === 0)
        return '';
    let out = '';
    for (const token of tokens) {
        switch (token.type) {
            case 'strong':
                out += `<strong>${renderSafeInlineTokens(token.tokens)}</strong>`;
                break;
            case 'em':
                out += `<em>${renderSafeInlineTokens(token.tokens)}</em>`;
                break;
            case 'codespan':
                out += `<code>${escapeHtml(extractCodespanText(token))}</code>`;
                break;
            case 'br':
                out += '<br>';
                break;
            case 'link': {
                const link = token;
                const label = renderSafeInlineTokens(link.tokens);
                const safeHref = sanitizeLinkHref(link.href);
                if (!safeHref) {
                    out += `<span>${label}</span>`;
                }
                else {
                    const titleAttr = link.title
                        ? ` title="${escapeAngleBrackets(link.title).replace(/"/g, '&quot;')}"`
                        : '';
                    out += `<a href="${escapeHtml(safeHref)}"${titleAttr}>${label}</a>`;
                }
                break;
            }
            case 'html':
                out += escapeHtml(token.text);
                break;
            case 'image':
                out += escapeHtml(token.text ?? '');
                break;
            case 'del':
                out += renderSafeInlineTokens(token.tokens);
                break;
            case 'escape':
                out += escapeAngleBrackets(token.text);
                break;
            case 'text': {
                const textTok = token;
                out += textTok.tokens
                    ? renderSafeInlineTokens(textTok.tokens)
                    : escapeAngleBrackets(textTok.text);
                break;
            }
            default:
                if ('tokens' in token && Array.isArray(token.tokens)) {
                    out += renderSafeInlineTokens(token.tokens);
                }
                else if ('raw' in token && typeof token.raw === 'string') {
                    out += escapeHtml(token.raw);
                }
                break;
        }
    }
    return out;
}
/**
 * Sanitized inline markdown-to-HTML renderer preventing XSS, script injection,
 * srcdoc, attribute injection, and unescaped HTML vectors by rendering only an
 * explicit allowlist of inline markdown tokens (`strong`, `em`, `code`, `br`, `a`/`span`)
 * and escaping all raw HTML at the token boundary.
 */
export function renderSanitizedMarkdown(text) {
    if (!text)
        return '';
    const tokens = marked.Lexer.lexInline(text, { gfm: true, breaks: true });
    return renderSafeInlineTokens(tokens);
}
/** Backward-compatible alias for renderSanitizedMarkdown. */
export const simpleMarkdown = renderSanitizedMarkdown;
const NO_VALUE = createSignal(null);
const NO_READONLY = createSignal(false);
const ALWAYS_RELEVANT = createSignal(true);
const NO_TEXT = createSignal(null);
/**
 * Live text and Bind relevance for a node planned from a display Item. The planner links it by
 * `bindPath` (an instance path once repeats are stamped) and drops the value `bind`; a Text with
 * `bind` shows a field value instead. Text is `engine.getItemLabelSignal` (Locale `<key>.label@context`
 * → `<key>.label` → `labels[context]` → inline, `{{}}` in the Item's instance scope). Same rule as
 * webcomponent display-host `watchCompText` / `renderWithDisplayItemRelevance`.
 */
function useDisplayItem(node) {
    const { engine } = useFormspecContext();
    const path = !node.props?.bind && typeof node.bindPath === 'string' ? node.bindPath : null;
    const found = path ? findItemByKey(engine.getDefinition().items ?? [], path) : null;
    const item = found?.type === 'display' ? found : null;
    const textSignal = useMemo(() => {
        if (!item || !path)
            return NO_TEXT;
        const label = engine.getItemLabelSignal(path);
        return label ?? computed(() => engine.getLabel(item));
    }, [engine, item, path]);
    const text = useSignal(textSignal);
    const relevant = useSignal((item && path && engine.relevantSignals[path]) || ALWAYS_RELEVANT);
    return { text, relevant };
}
/** Renders a display node — checks for user override before built-in rendering. */
export function DisplayNode({ node }) {
    const { components } = useFormspecContext();
    const displayItem = useDisplayItem(node);
    if (!displayItem.relevant)
        return null;
    // A Divider's text prop is `label` (component §5.15); every other display component's is `text`.
    const textProp = node.component === 'Divider' ? 'label' : 'text';
    const text = displayItem.text ?? (node.props?.[textProp] || node.fieldItem?.label || '');
    const Override = components.display?.[node.component];
    if (Override) {
        return _jsx(Override, { node: node, text: text });
    }
    const cssClass = node.cssClasses?.join(' ') || undefined;
    const style = node.style;
    const graphAttrs = projectionMetadataAttrs(node);
    switch (node.component) {
        case 'Heading': {
            const level = node.props?.level || 2;
            const Tag = `h${Math.min(6, Math.max(1, level))}`;
            return _jsx(Tag, { className: `formspec-heading${cssClass ? ` ${cssClass}` : ''}`, style: style, ...graphAttrs, children: text });
        }
        case 'Divider':
            return _jsx(DividerLayout, { node: node, themeClass: cssClass ?? '', style: style, label: text });
        case 'Alert': {
            const severity = node.props?.severity || 'info';
            const alertRole = severity === 'error' || severity === 'warning' ? 'alert' : 'status';
            const dismissible = node.props?.dismissible === true;
            return (_jsx(DismissibleAlert, { severity: severity, alertRole: alertRole, dismissible: dismissible, text: text, cssClass: cssClass, style: style, metadataAttrs: graphAttrs }));
        }
        case 'Badge': {
            const variant = node.props?.variant || 'default';
            return (_jsx("span", { className: `formspec-badge formspec-badge--${variant}${cssClass ? ' ' + cssClass : ''}`, style: style, ...graphAttrs, children: text }));
        }
        case 'ProgressBar': {
            const bindPath = node.props?.bind;
            const max = node.props?.max ?? 100;
            const showPercent = node.props?.showPercent === true;
            const progressLabel = node.props?.label || 'Progress';
            if (bindPath) {
                return (_jsx(BoundProgressBar, { bind: bindPath, max: max, showPercent: showPercent, progressLabel: progressLabel, cssClass: cssClass, style: style, metadataAttrs: graphAttrs }));
            }
            const value = node.props?.value ?? 0;
            const pct = Math.round((value / max) * 100);
            return (_jsxs("div", { className: `formspec-progress-bar${cssClass ? ' ' + cssClass : ''}`, style: style, ...graphAttrs, children: [_jsx("progress", { value: value, max: max, "aria-label": progressLabel }), showPercent && (_jsxs("span", { className: "formspec-progress-percent", children: [pct, "%"] }))] }));
        }
        case 'Summary': {
            const items = node.props?.items || [];
            return (_jsx(SummaryDisplay, { node: node, items: items, cssClass: cssClass, style: style, metadataAttrs: graphAttrs }));
        }
        case 'DataTable':
            return _jsx(DataTableDisplay, { node: node, cssClass: cssClass, style: style, metadataAttrs: graphAttrs });
        case 'ValidationSummary':
            return _jsx(ValidationSummaryDisplay, { node: node });
        case 'Text':
        default: {
            const format = node.props?.format;
            const bindPath = node.props?.bind;
            const textClassName = `formspec-text${format === 'markdown' ? ' formspec-text--markdown' : ''}${cssClass ? ` ${cssClass}` : ''}`;
            if (format === 'markdown' && !bindPath) {
                return (_jsx("p", { className: textClassName, style: style, ...graphAttrs, dangerouslySetInnerHTML: { __html: renderSanitizedMarkdown(text) } }));
            }
            return (_jsx("p", { className: textClassName, style: style, ...graphAttrs, children: bindPath ? _jsx(BoundText, { bind: bindPath }) : text }));
        }
    }
}
function SummaryDisplay({ node: _node, items, cssClass, style, metadataAttrs, }) {
    return (_jsx("dl", { className: `formspec-summary${cssClass ? ' ' + cssClass : ''}`, style: style, ...metadataAttrs, children: items.map((item, i) => (_jsx(SummaryItem, { label: item.label, bind: item.bind, metadataAttrs: needTraceAttrs(generationNeedAnchors(item)) }, item.bind || i))) }));
}
function BoundText({ bind }) {
    const { engine } = useFormspecContext();
    const sig = engine.signals[bind] ?? NO_VALUE;
    const rawValue = useSignal(sig);
    return _jsx(_Fragment, { children: rawValue != null ? jsonValueText(rawValue) : '' });
}
function BoundProgressBar({ bind, max, showPercent, progressLabel, cssClass, style, metadataAttrs }) {
    const { engine } = useFormspecContext();
    const sig = engine.signals[bind] ?? NO_VALUE;
    const rawValue = useSignal(sig);
    const value = Number(jsonValueText(rawValue)) || 0; // Display-only progress approximation.
    const pct = Math.round((value / max) * 100);
    return (_jsxs("div", { className: `formspec-progress-bar${cssClass ? ' ' + cssClass : ''}`, style: style, ...metadataAttrs, children: [_jsx("progress", { value: value, max: max, "aria-label": progressLabel }), showPercent && (_jsxs("span", { className: "formspec-progress-percent", children: [pct, "%"] }))] }));
}
function DismissibleAlert({ severity, alertRole, dismissible, text, cssClass, style, metadataAttrs }) {
    const chrome = useChromeText();
    const [dismissed, setDismissed] = useState(false);
    if (dismissed)
        return null;
    return (_jsxs("div", { role: alertRole, className: `formspec-alert formspec-alert--${severity}${dismissible ? ' formspec-alert--dismissible' : ''}${cssClass ? ' ' + cssClass : ''}`, style: style, ...metadataAttrs, children: [text, dismissible && (_jsx("button", { type: "button", className: "formspec-alert-close", "aria-label": chrome('alert.dismiss'), onClick: () => setDismissed(true), children: _jsx("span", { "aria-hidden": "true", children: "\u00D7" }) }))] }));
}
function formatMoney(value, locale = 'en-US') {
    if (value == null)
        return '\u2014';
    if (typeof value === 'object' && value !== null && 'amount' in value) {
        const money = value;
        return formatExactCurrency(jsonValueText(money.amount), money.currency || 'USD', locale);
    }
    return jsonValueText(value);
}
function decorateExactValue(text, prefix, suffix) {
    if (!text)
        return text;
    return `${prefix ?? ''}${text}${suffix ?? ''}`;
}
function SummaryItem({ label, bind, metadataAttrs, }) {
    const { engine } = useFormspecContext();
    const rawValue = useSignal(bind ? (engine.signals[bind] ?? NO_VALUE) : NO_VALUE);
    const fieldDef = bind ? findItemByKey(engine.getDefinition().items ?? [], bind) : null;
    const displayValue = rawValue != null
        ? (typeof rawValue === 'object' && rawValue !== null && 'amount' in rawValue
            ? formatMoney(rawValue)
            : decorateExactValue(jsonValueText(rawValue), fieldDef?.prefix, fieldDef?.suffix))
        : '\u2014';
    return (_jsxs(_Fragment, { children: [_jsx("dt", { ...metadataAttrs, children: label }), _jsx("dd", { ...metadataAttrs, children: displayValue })] }));
}
function DataTableCell({ signalPath, column, fieldDef, defaultCurrency, metadataAttrs, }) {
    const { engine } = useFormspecContext();
    const rawValue = useSignal(engine.signals[signalPath] ?? NO_VALUE);
    const readonly = useSignal(engine.readonlySignals[signalPath] ?? NO_READONLY);
    const select = useNativeSelect(value => engine.setValue(signalPath, value || null));
    const isEditable = column.editable !== false;
    const dataType = fieldDef?.dataType || column.type;
    const optionSetEntry = fieldDef?.optionSet
        ? engine.getDefinition()?.optionSets?.[fieldDef.optionSet]
        : undefined;
    const optionSetChoices = optionSetEntry && typeof optionSetEntry === 'object' && 'options' in optionSetEntry
        ? optionSetEntry.options
        : Array.isArray(optionSetEntry)
            ? optionSetEntry
            : undefined;
    const choices = column.choices ?? optionSetChoices ?? fieldDef?.options ?? [];
    const prefix = fieldDef?.prefix;
    const suffix = fieldDef?.suffix;
    const wrapControl = (control) => {
        if (!prefix && !suffix)
            return control;
        return (_jsxs("div", { className: "formspec-datatable-cell-wrapper", children: [prefix ? _jsx("span", { className: "formspec-datatable-prefix", children: prefix }) : null, control, suffix ? _jsx("span", { className: "formspec-datatable-prefix", children: suffix }) : null] }));
    };
    if (!isEditable) {
        let displayValue = rawValue != null ? jsonValueText(rawValue) : '';
        let formattedMoney = false;
        if (dataType === 'money' && rawValue != null && typeof rawValue === 'object') {
            const money = rawValue;
            displayValue = formatExactCurrency(jsonValueText(money.amount ?? rawValue), money.currency || fieldDef?.currency || column.currency || defaultCurrency);
            formattedMoney = true;
        }
        else if ((dataType === 'choice' || dataType === 'select') && choices.length > 0) {
            const match = choices.find((c) => c.value === rawValue);
            if (match)
                displayValue = match.label;
        }
        if (!formattedMoney && displayValue !== '') {
            displayValue = decorateExactValue(displayValue, prefix, suffix);
        }
        return _jsx("td", { ...metadataAttrs, "data-name": signalPath, children: displayValue });
    }
    if (dataType === 'boolean') {
        return (_jsx("td", { ...metadataAttrs, "data-name": signalPath, children: _jsx("input", { className: "formspec-datatable-input", type: "checkbox", checked: !!rawValue, "aria-label": column.header, disabled: readonly, onChange: (e) => engine.setValue(signalPath, e.target.checked) }) }));
    }
    if ((dataType === 'choice' || dataType === 'select') && choices.length > 0) {
        return (_jsx("td", { ...metadataAttrs, "data-name": signalPath, children: wrapControl(_jsxs("select", { className: "formspec-datatable-input", name: signalPath, value: rawValue != null ? jsonValueText(rawValue) : '', "aria-label": column.header, disabled: readonly, ...select, children: [_jsx("option", { value: "" }), choices.map((c) => (_jsx("option", { value: c.value, children: c.label ?? c.value }, c.value)))] })) }));
    }
    if (dataType === 'number' || dataType === 'integer' || dataType === 'decimal' || dataType === 'money') {
        const moneyValue = rawValue != null && typeof rawValue === 'object' && 'amount' in rawValue
            ? rawValue.amount
            : undefined;
        const numericDisplay = jsonValueText(moneyValue ?? rawValue);
        return (_jsx("td", { ...metadataAttrs, "data-name": signalPath, children: wrapControl(_jsx("input", { className: "formspec-datatable-input", name: signalPath, type: "number", step: column.step != null ? jsonValueText(column.step) : (dataType === 'integer' ? '1' : 'any'), min: column.min != null ? jsonValueText(column.min) : undefined, max: column.max != null ? jsonValueText(column.max) : undefined, value: numericDisplay, "aria-label": column.header, disabled: readonly, onWheel: (e) => {
                    if (document.activeElement === e.currentTarget)
                        e.currentTarget.blur();
                }, onChange: (e) => {
                    const value = e.target.value.trim();
                    if (!value) {
                        engine.setValue(signalPath, dataType === 'money' ? undefined : null);
                        return;
                    }
                    let next = value;
                    try {
                        next = clampJsonNumber(value, column.min, column.max);
                    }
                    catch { /* Preserve invalid text for the native field validator. */ }
                    if (dataType === 'money' && next != null) {
                        engine.setValue(signalPath, {
                            amount: jsonValueText(next),
                            currency: fieldDef?.currency || column.currency || defaultCurrency,
                        });
                    }
                    else {
                        engine.setValue(signalPath, next);
                    }
                } })) }));
    }
    if (dataType === 'date') {
        return (_jsx("td", { ...metadataAttrs, "data-name": signalPath, children: wrapControl(_jsx("input", { className: "formspec-datatable-input", name: signalPath, type: "date", value: rawValue != null ? jsonValueText(rawValue) : '', "aria-label": column.header, disabled: readonly, onChange: (e) => engine.setValue(signalPath, e.target.value) })) }));
    }
    return (_jsx("td", { ...metadataAttrs, "data-name": signalPath, children: wrapControl(_jsx("input", { className: "formspec-datatable-input", name: signalPath, type: "text", value: rawValue != null ? jsonValueText(rawValue) : '', "aria-label": column.header, disabled: readonly, onChange: (e) => engine.setValue(signalPath, e.target.value) })) }));
}
function DataTableDisplay({ node, cssClass, style, metadataAttrs, }) {
    const chrome = useChromeText();
    const { engine } = useFormspecContext();
    const bindKey = node.bindPath ?? node.props?.bind;
    const columns = node.props?.columns || [];
    // Component §6.14: both default to true; false only hides the affordance (§4.4).
    const allowAdd = node.props?.allowAdd !== false;
    const allowRemove = node.props?.allowRemove !== false;
    const showRowNumbers = node.props?.showRowNumbers === true;
    const groupItem = bindKey ? findItemByKey(engine.getDefinition().items ?? [], bindKey) : null;
    const fieldByKey = new Map();
    if (groupItem?.type === 'group' && Array.isArray(groupItem.children)) {
        for (const child of groupItem.children) {
            if (child?.type === 'field' && child.key)
                fieldByKey.set(child.key, child);
        }
    }
    const defaultCurrency = engine.getDefinition()?.formPresentation?.defaultCurrency || 'USD';
    const repeatPath = bindKey || '';
    const { count, relevant, canAdd, canRemove } = useRepeatAffordances(repeatPath, { allowAdd, allowRemove });
    const handleAdd = useCallback(() => {
        if (repeatPath && canAdd)
            engine.addRepeatInstance(repeatPath);
    }, [canAdd, engine, repeatPath]);
    const handleRemove = useCallback((idx) => {
        if (repeatPath)
            engine.removeRepeatInstance(repeatPath, idx);
    }, [engine, repeatPath]);
    if (!relevant)
        return null;
    if (!bindKey || columns.length === 0) {
        return (_jsx("div", { className: `formspec-data-table-wrapper${cssClass ? ' ' + cssClass : ''}`, style: style, "data-bind": bindKey, "data-repeat-path": bindKey, ...metadataAttrs, children: _jsx("table", { className: "formspec-data-table" }) }));
    }
    return (_jsxs("div", { className: `formspec-data-table-wrapper${cssClass ? ' ' + cssClass : ''}`, style: style, "data-bind": bindKey, "data-repeat-path": bindKey, ...metadataAttrs, children: [_jsxs("table", { className: "formspec-data-table", children: [node.props?.title && (_jsx("caption", { children: node.props?.title })), _jsx("thead", { children: _jsxs("tr", { children: [showRowNumbers && _jsx("th", { scope: "col", children: "#" }), columns.map((col, ci) => (_jsx("th", { scope: "col", ...needTraceAttrs(generationNeedAnchors(col)), children: col.header }, ci))), allowRemove && (_jsx("th", { scope: "col", children: _jsx("span", { className: "formspec-sr-only", children: "Actions" }) }))] }) }), _jsx("tbody", { children: Array.from({ length: count }, (_, i) => (_jsxs("tr", { "data-repeat-path": `${bindKey}[${i}]`, children: [showRowNumbers && _jsx("td", { className: "formspec-row-number", children: i + 1 }), columns.map((col, ci) => (_jsx(DataTableCell, { signalPath: `${bindKey}[${i}].${col.bind}`, column: col, fieldDef: fieldByKey.get(col.bind), defaultCurrency: defaultCurrency, metadataAttrs: needTraceAttrs(generationNeedAnchors(col)) }, ci))), allowRemove && (_jsx("td", { children: canRemove && (_jsx("button", { type: "button", className: "formspec-datatable-remove formspec-button-danger formspec-focus-ring", "aria-label": chrome('dataTable.removeRow', { index: i + 1 }), onClick: () => handleRemove(i), children: chrome('dataTable.remove') })) }))] }, i))) })] }), canAdd && (_jsx("button", { type: "button", className: "formspec-datatable-add formspec-focus-ring", onClick: handleAdd, children: chrome('dataTable.addRow') }))] }));
}
/** A placed ValidationSummary: its own props (source, mode, showFieldErrors, jumpLinks, dedupe) decide what shows. */
function ValidationSummaryDisplay({ node }) {
    return _jsx(ValidationSummary, { comp: (node.props ?? {}), autoFocus: false });
}
