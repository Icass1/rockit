"use client";

import {
    useEffect,
    useRef,
    useSyncExternalStore,
    type CSSProperties,
    type JSX,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";

const sizeClasses = {
    sm: "max-w-sm",
    md: "max-w-md",
    lg: "max-w-lg",
    "3xl": "max-w-3xl",
} as const;

const subscribe = (): (() => void) => () => {};
const clientSnapshot = (): boolean => true;
const serverSnapshot = (): boolean => false;

/** True when the point lies on the ::backdrop, outside the dialog's own box. */
function isOnBackdrop(
    dialog: HTMLDialogElement,
    clientX: number,
    clientY: number
): boolean {
    const rect = dialog.getBoundingClientRect();
    return (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
    );
}

/**
 * Native dialog owns focus containment, Escape handling and focus restoration.
 * A press that starts on the backdrop closes it; a press that starts inside and
 * is released on the backdrop (for example, selecting text) keeps it open.
 */
export function Dialog({
    open,
    onClose,
    titleId,
    children,
    className = "",
    size = "lg",
    style,
}: {
    open: boolean;
    onClose: () => void;
    titleId: string;
    children: ReactNode;
    className?: string;
    size?: keyof typeof sizeClasses;
    style?: CSSProperties;
}): JSX.Element | null {
    const mounted = useSyncExternalStore(
        subscribe,
        clientSnapshot,
        serverSnapshot
    );
    const ref = useRef<HTMLDialogElement>(null);
    const pressedOnBackdrop = useRef(false);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (!open) {
            if (dialog.open) dialog.close();
            return;
        }
        const trigger =
            document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        if (!dialog.open) dialog.showModal();
        return () => {
            document.body.style.overflow = overflow;
            if (dialog.open) dialog.close();
            // A keyed owner can remove the node before native close restores focus.
            if (trigger?.isConnected) trigger.focus({ preventScroll: true });
        };
    }, [open, mounted]);

    if (!mounted) return null;

    // Keep library masonry rules from overriding the dialog's size and margins.
    return createPortal(
        <dialog
            ref={ref}
            style={style}
            aria-labelledby={titleId}
            onCancel={(event) => {
                event.preventDefault();
                onClose();
            }}
            onClose={onClose}
            onPointerDown={(event) => {
                // Backdrop presses target the dialog itself; padding and the
                // scrollbar do too, so also require a point outside its box.
                pressedOnBackdrop.current =
                    event.target === event.currentTarget &&
                    isOnBackdrop(
                        event.currentTarget,
                        event.clientX,
                        event.clientY
                    );
            }}
            onClick={() => {
                const startedOnBackdrop = pressedOnBackdrop.current;
                pressedOnBackdrop.current = false;
                if (startedOnBackdrop) onClose();
            }}
            className={`overlay-surface border-border bg-popover text-popover-foreground backdrop:bg-scrim fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${sizeClasses[size]} overflow-y-auto rounded-2xl border p-6 shadow-xl ${className}`}
        >
            {children}
        </dialog>,
        document.body
    );
}
