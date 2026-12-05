/** @filedesc Gives the dock and sibling form content the same mobile clearance. */
import type { ReactNode } from 'react';
import { type MobileBottomDockProps } from './mobile-bottom-dock.js';
export interface MobileSurfaceShellProps {
    children: ReactNode;
    dock?: MobileBottomDockProps;
    /** Override the 64px dock height with a CSS length (clamped to a 64px minimum). The safe-area inset is added separately. */
    dockHeight?: string;
    className?: string;
}
/** Wrap both the form (including any ChangeSlip) and its dock in this shell. */
export declare function MobileSurfaceShell({ children, dock, dockHeight, className }: MobileSurfaceShellProps): import("react/jsx-runtime").JSX.Element;
