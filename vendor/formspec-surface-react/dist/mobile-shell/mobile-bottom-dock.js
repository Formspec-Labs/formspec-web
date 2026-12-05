import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
const ICONS = {
    sections: 'M3 4h14M3 10h14M3 16h14',
    findings: 'M4 18V3m0 1h11l-2.5 3L15 10H4',
    jump: 'M13 13l4 4M14 8.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0Z',
};
function DockIcon({ name }) {
    return (_jsx("svg", { "aria-hidden": "true", focusable: "false", width: "20", height: "20", viewBox: "0 0 20 20", fill: "none", stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round", children: _jsx("path", { d: ICONS[name] }) }));
}
export function MobileBottomDock({ sectionsLabel = 'Sections', onOpenSections, findingsCount = 0, findingsSeverity = 'none', findingsLabel = 'Findings', onOpenFindings, jumpLabel = 'Jump', onOpenJump, primaryAction, className = '', }) {
    return (_jsxs("nav", { className: `fs-surface-primitive fs-mobile-dock ${className}`, "aria-label": "Form actions", children: [onOpenSections && (_jsxs("button", { type: "button", className: "fs-mobile-dock__trigger", "aria-haspopup": "dialog", onClick: onOpenSections, children: [_jsx(DockIcon, { name: "sections" }), _jsx("span", { className: "fs-mobile-dock__label", children: sectionsLabel })] })), onOpenFindings && (_jsxs("button", { type: "button", className: "fs-mobile-dock__trigger", "aria-haspopup": "dialog", onClick: onOpenFindings, children: [_jsx(DockIcon, { name: "findings" }), _jsx("span", { className: "fs-mobile-dock__label", children: findingsLabel }), findingsCount > 0 && (_jsxs(_Fragment, { children: [_jsx("span", { className: "fs-mobile-dock__badge", "data-tone": findingsSeverity, "aria-hidden": "true", children: findingsCount }), _jsxs("span", { className: "fs-surface-visually-hidden", children: [findingsCount, " ", findingsSeverity === 'error' ? 'including blocking errors'
                                        : findingsSeverity === 'warning' ? 'warnings' : 'total'] })] }))] })), onOpenJump && (_jsxs("button", { type: "button", className: "fs-mobile-dock__trigger", "aria-haspopup": "dialog", onClick: onOpenJump, children: [_jsx(DockIcon, { name: "jump" }), _jsx("span", { className: "fs-mobile-dock__label", children: jumpLabel })] })), primaryAction && (_jsx("button", { type: "button", className: "fs-surface-action-button fs-surface-action-button--primary fs-mobile-dock__primary", onClick: primaryAction.onClick, disabled: primaryAction.disabled, "aria-label": primaryAction.ariaLabel, children: _jsx("span", { className: "fs-mobile-dock__label", children: primaryAction.label }) }))] }));
}
