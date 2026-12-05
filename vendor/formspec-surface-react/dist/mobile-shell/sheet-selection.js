/** @filedesc Lets a sheet row dismiss its containing sheet before moving focus. */
import { createContext, useContext } from 'react';
export const SheetDismissContext = createContext(null);
const runSelection = (select) => select?.();
/** Run a selection after the containing sheet closes and restores focus.
 * Outside a sheet, run the selection immediately.
 */
export function useSheetSelection() {
    return useContext(SheetDismissContext) ?? runSelection;
}
