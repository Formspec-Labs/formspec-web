/** @filedesc Controlled line filters with visible counts and pressed states. */
export interface LensBarItem {
    id: string;
    label: string;
    count: number;
}
export interface LensBarProps {
    lenses: readonly LensBarItem[];
    selectedId: string;
    onSelectLens: (id: string) => void;
    ariaLabel?: string;
    className?: string;
}
export declare function LensBar({ lenses, selectedId, onSelectLens, ariaLabel, className }: LensBarProps): import("react/jsx-runtime").JSX.Element;
