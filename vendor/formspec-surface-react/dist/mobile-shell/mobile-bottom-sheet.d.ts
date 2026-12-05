/** @filedesc Controlled modal sheet with a native top layer and a non-native fallback. */
import { type ReactNode } from 'react';
export interface MobileBottomSheetProps {
    open: boolean;
    title: string;
    /** Set open to false. Item callbacks run after dismissal and focus restoration. */
    onClose: () => void;
    children: ReactNode;
    closeLabel?: string;
    className?: string;
}
export declare function MobileBottomSheet({ open, title, onClose, children, closeLabel, className, }: MobileBottomSheetProps): import("react/jsx-runtime").JSX.Element;
