import { useEffect, useRef } from 'react';

const FOCUSABLE = [
    'a[href]',
    'button:not([disabled])',
    'textarea:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Dialog focus behaviour per the Portable Design Standard:
 * focus moves into the dialog on open, Tab stays trapped inside,
 * and focus returns to the trigger element when the dialog closes.
 */
const useDialogFocus = (open = true) => {
    const containerRef = useRef(null);

    useEffect(() => {
        if (!open) return undefined;
        const previous = typeof document !== 'undefined' ? document.activeElement : null;
        const container = containerRef.current;
        if (!container) return undefined;

        const list = () => Array.from(container.querySelectorAll(FOCUSABLE))
            .filter((el) => el.offsetParent !== null || el === document.activeElement);

        const raf = requestAnimationFrame(() => {
            const first = list()[0];
            if (first) first.focus();
            else container.focus();
        });

        const onKeyDown = (e) => {
            if (e.key !== 'Tab') return;
            const items = list();
            if (items.length === 0) {
                e.preventDefault();
                container.focus();
                return;
            }
            const first = items[0];
            const last = items[items.length - 1];
            const active = document.activeElement;

            if (!container.contains(active)) {
                e.preventDefault();
                (e.shiftKey ? last : first).focus();
                return;
            }
            if (e.shiftKey && active === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && active === last) {
                e.preventDefault();
                first.focus();
            }
        };

        document.addEventListener('keydown', onKeyDown);
        return () => {
            cancelAnimationFrame(raf);
            document.removeEventListener('keydown', onKeyDown);
            if (previous && typeof previous.focus === 'function') {
                previous.focus({ preventScroll: true });
            }
        };
    }, [open]);

    return containerRef;
};

export default useDialogFocus;
