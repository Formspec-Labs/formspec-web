export type SheetDismiss = (afterClose?: () => void) => void;
export declare const SheetDismissContext: import("react").Context<SheetDismiss | null>;
/** Run a selection after the containing sheet closes and restores focus.
 * Outside a sheet, run the selection immediately.
 */
export declare function useSheetSelection(): SheetDismiss;
