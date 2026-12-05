import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/** @filedesc Controlled modal sheet with a native top layer and a non-native fallback. */
import { useEffect, useId, useRef } from 'react';
import { SheetDismissContext } from './sheet-selection.js';
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [contenteditable="true"], [tabindex]';
export function MobileBottomSheet({ open, title, onClose, children, closeLabel = 'Close', className = '', }) {
    const titleId = useId();
    const dialogRef = useRef(null);
    const closeRef = useRef(null);
    const onCloseRef = useRef(onClose);
    const afterClose = useRef(undefined);
    const pointerOnBackdrop = useRef(undefined);
    const dragStart = useRef(undefined);
    function dismiss(select) {
        afterClose.current = select;
        onClose();
    }
    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);
    useEffect(() => {
        const dialog = dialogRef.current;
        if (!open || !dialog)
            return;
        const owner = dialog.ownerDocument;
        const opener = owner.activeElement;
        const initial = dialog.querySelector('[data-fs-sheet-initial-focus]') ?? closeRef.current;
        let native = false;
        if (typeof dialog.showModal === 'function' && typeof dialog.close === 'function') {
            try {
                dialog.showModal();
                native = dialog.open;
            }
            catch {
                // Partial DOM implementations can expose the method without supporting modal dialogs.
            }
        }
        const keepFocusInside = (event) => {
            if (event.target && !dialog.contains(event.target))
                initial?.focus();
        };
        const closeOnEscape = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing)
                return;
            event.preventDefault();
            event.stopPropagation();
            afterClose.current = undefined;
            onCloseRef.current();
        };
        if (!native) {
            dialog.setAttribute('data-modal-fallback', '');
            dialog.setAttribute('open', '');
            owner.addEventListener('focusin', keepFocusInside);
            owner.addEventListener('keydown', closeOnEscape);
        }
        initial?.focus();
        return () => {
            owner.removeEventListener('focusin', keepFocusInside);
            owner.removeEventListener('keydown', closeOnEscape);
            if (native && dialog.open)
                dialog.close();
            dialog.removeAttribute('open');
            dialog.removeAttribute('data-modal-fallback');
            dialog.style.removeProperty('--fs-surface-sheet-drag');
            dragStart.current = undefined;
            pointerOnBackdrop.current = undefined;
            if (opener?.isConnected)
                opener.focus({ preventScroll: true });
            const select = afterClose.current;
            afterClose.current = undefined;
            select?.();
        };
    }, [open]);
    function endDrag(event, commit) {
        const start = dragStart.current;
        if (start === undefined)
            return;
        dragStart.current = undefined;
        dialogRef.current?.style.removeProperty('--fs-surface-sheet-drag');
        if (commit && event.clientY - start > 80)
            dismiss();
    }
    return (_jsxs(_Fragment, { children: [_jsx("dialog", { ref: dialogRef, className: `fs-surface-primitive fs-mobile-sheet ${className}`, "aria-modal": "true", "aria-labelledby": titleId, onCancel: (event) => { event.preventDefault(); dismiss(); }, onClose: (event) => { if (open && !event.currentTarget.open)
                    dismiss(); }, onPointerDown: (event) => { pointerOnBackdrop.current = event.target === event.currentTarget; }, onClick: (event) => {
                    if (event.target === event.currentTarget && pointerOnBackdrop.current !== false)
                        dismiss();
                    pointerOnBackdrop.current = undefined;
                }, onKeyDown: (event) => {
                    const dialog = event.currentTarget;
                    if (!dialog.hasAttribute('data-modal-fallback') || event.defaultPrevented || event.nativeEvent.isComposing)
                        return;
                    if (event.key !== 'Tab')
                        return;
                    const stops = [...dialog.querySelectorAll(FOCUSABLE)].filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[hidden], [inert]') &&
                        (element.checkVisibility?.() ?? true));
                    const first = stops[0];
                    const last = stops[stops.length - 1];
                    const focused = dialog.ownerDocument.activeElement;
                    if (event.shiftKey ? focused === first : focused === last) {
                        event.preventDefault();
                        (event.shiftKey ? last : first)?.focus();
                    }
                }, children: _jsx(SheetDismissContext.Provider, { value: dismiss, children: _jsxs("div", { className: "fs-mobile-sheet__panel", children: [_jsxs("div", { className: "fs-mobile-sheet__header", onPointerDown: (event) => {
                                    if (!event.isPrimary || event.button !== 0 || event.target.closest('button'))
                                        return;
                                    const view = event.currentTarget.ownerDocument.defaultView;
                                    if (!view?.matchMedia?.('(max-width: 768px)').matches ||
                                        typeof event.currentTarget.setPointerCapture !== 'function')
                                        return;
                                    event.currentTarget.setPointerCapture(event.pointerId);
                                    dragStart.current = event.clientY;
                                }, onPointerMove: (event) => {
                                    if (!event.isPrimary || dragStart.current === undefined)
                                        return;
                                    dialogRef.current?.style.setProperty('--fs-surface-sheet-drag', `${Math.max(0, event.clientY - dragStart.current)}px`);
                                }, onPointerUp: (event) => endDrag(event, true), onPointerCancel: (event) => endDrag(event, false), onLostPointerCapture: (event) => endDrag(event, false), children: [_jsx("div", { className: "fs-mobile-sheet__grab", "aria-hidden": "true" }), _jsx("h2", { id: titleId, children: title }), _jsx("button", { type: "button", ref: closeRef, className: "fs-mobile-sheet__close", onClick: () => dismiss(), children: closeLabel })] }), open && _jsx("div", { className: "fs-mobile-sheet__body", children: children })] }) }) }), _jsx("div", { className: "fs-mobile-sheet__backdrop", "aria-hidden": "true", onClick: () => dismiss() })] }));
}
