/** @filedesc Reusable section and findings lists for the mobile sheet. */
import type { FieldRulerTick } from '@formspec-org/layout';
export interface SectionsSheetItem {
    id: string;
    title: string;
    ticks: readonly FieldRulerTick[];
    answeredCount: number;
    totalCount?: number;
}
export interface SectionsSheetContentProps {
    sections: readonly SectionsSheetItem[];
    currentSectionId?: string;
    onSelectSection: (id: string) => void;
}
export declare function SectionsSheetContent({ sections, currentSectionId, onSelectSection }: SectionsSheetContentProps): import("react/jsx-runtime").JSX.Element;
export interface FindingsSheetItem {
    id: string;
    label: string;
    message: string;
    severity: 'warning' | 'error';
}
export interface FindingsSheetContentProps {
    findings: readonly FindingsSheetItem[];
    onSelectFinding: (id: string) => void;
}
export declare function FindingsSheetContent({ findings, onSelectFinding }: FindingsSheetContentProps): import("react/jsx-runtime").JSX.Element;
