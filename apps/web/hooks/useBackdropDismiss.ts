"use client";

import { useRef, type MouseEvent, type PointerEvent } from "react";

/**
 * Backdrop handlers that dismiss only when the press started on the backdrop.
 * A drag that starts inside the surface and is released on the backdrop
 * (for example, selecting text) keeps the overlay open.
 */
export function useBackdropDismiss<T extends HTMLElement>(
    onDismiss: () => void
): {
    onPointerDown: (event: PointerEvent<T>) => void;
    onClick: (event: MouseEvent<T>) => void;
} {
    const pressedOnBackdrop = useRef(false);

    return {
        onPointerDown: (event): void => {
            pressedOnBackdrop.current = event.target === event.currentTarget;
        },
        onClick: (event): void => {
            const startedOnBackdrop = pressedOnBackdrop.current;
            pressedOnBackdrop.current = false;
            if (startedOnBackdrop) onDismiss();
        },
    };
}
