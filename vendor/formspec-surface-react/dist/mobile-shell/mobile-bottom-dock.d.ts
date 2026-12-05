/** @filedesc Thumb-reachable section, findings, jump, and primary actions. */
export interface MobileBottomDockProps {
    sectionsLabel?: string;
    onOpenSections?: () => void;
    findingsCount?: number;
    findingsSeverity?: 'none' | 'warning' | 'error';
    findingsLabel?: string;
    onOpenFindings?: () => void;
    jumpLabel?: string;
    onOpenJump?: () => void;
    primaryAction?: {
        label: string;
        onClick: () => void;
        disabled?: boolean;
        ariaLabel?: string;
    };
    className?: string;
}
export declare function MobileBottomDock({ sectionsLabel, onOpenSections, findingsCount, findingsSeverity, findingsLabel, onOpenFindings, jumpLabel, onOpenJump, primaryAction, className, }: MobileBottomDockProps): import("react/jsx-runtime").JSX.Element;
