export interface QuickJumpSheetItem {
    id: string;
    label: string;
    kind: 'finding' | 'section' | 'line' | 'view';
    keywords?: string;
}
export interface QuickJumpSheetContentProps {
    items: readonly QuickJumpSheetItem[];
    onSelectItem: (id: string) => void;
    searchLabel?: string;
    placeholder?: string;
}
export declare function QuickJumpSheetContent({ items, onSelectItem, searchLabel, placeholder, }: QuickJumpSheetContentProps): import("react/jsx-runtime").JSX.Element;
