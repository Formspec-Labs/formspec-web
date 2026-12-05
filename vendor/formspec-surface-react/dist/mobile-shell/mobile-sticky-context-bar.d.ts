/** @filedesc Sticky mobile section title, field progress, and save status. */
import type { FieldRulerTick } from '@formspec-org/layout';
export interface MobileStickyContextBarProps {
    sectionTitle: string;
    ticks?: readonly FieldRulerTick[];
    saveState?: {
        label: string;
        tone?: 'saved' | 'saving' | 'offline' | 'error';
    };
    onSectionClick?: () => void;
    className?: string;
}
export declare function MobileStickyContextBar({ sectionTitle, ticks, saveState, onSectionClick, className, }: MobileStickyContextBarProps): import("react/jsx-runtime").JSX.Element;
