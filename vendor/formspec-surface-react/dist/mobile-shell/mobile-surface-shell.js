import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { MobileBottomDock } from './mobile-bottom-dock.js';
/** Wrap both the form (including any ChangeSlip) and its dock in this shell. */
export function MobileSurfaceShell({ children, dock, dockHeight, className = '' }) {
    const style = dock && dockHeight ? { '--fs-surface-dock-size': dockHeight } : undefined;
    return (_jsxs("div", { className: `fs-surface-primitive fs-surface-mobile-shell ${className}`, "data-has-dock": dock ? 'true' : undefined, style: style, children: [children, dock && _jsx(MobileBottomDock, { ...dock })] }));
}
