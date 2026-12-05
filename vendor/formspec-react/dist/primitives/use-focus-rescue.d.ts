/** @filedesc Moves focus to a related control when the button just pressed is removed by its own action. */
import { type MouseEvent, type RefObject } from 'react';
type FocusRef = RefObject<HTMLElement | null>;
/**
 * Returns `press(handler)`, a click-handler factory. After the press, once the pressed button has left the DOM
 * (re-rendered away, or the whole primitive unmounted), focus moves to `target`, else to `fallback` (the
 * primitive's own root, `tabIndex={-1}`) — but only if focus actually fell to the page. The press is forgotten
 * the moment focus leaves the button for anywhere else, so a later removal never pulls focus back.
 */
export declare function useFocusRescue(target: FocusRef | undefined, fallback: FocusRef): (handler: () => void) => (event: MouseEvent<HTMLElement>) => void;
export {};
