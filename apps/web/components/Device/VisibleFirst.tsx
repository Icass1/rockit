"use client";

import {
    Fragment,
    startTransition,
    useCallback,
    useEffect,
    useState,
    type JSX,
    type ReactNode,
} from "react";
import { afterFirstPaint } from "@/lib/device/firstPaint";

export interface VisibleFirstItem {
    key: string;
    content: ReactNode;
    /** An empty element exactly as large as the content; null when unknown. */
    space: ReactNode;
}

/** Shorter lists are drawn whole. */
const MIN_ITEMS = 24;
/** Items this close to the screen are drawn with it. */
const MARGIN_PX = 100;

/**
 * A long list whose first frame holds only the items on screen. Empty elements
 * of the same size stand in for the others while the browser places everything,
 * so the items on screen are drawn where they stay, in the same frame. The
 * others follow right after the paint: no stand-in is ever seen in place.
 */
export default function VisibleFirst({
    items,
    className,
    children,
}: {
    items: readonly VisibleFirstItem[];
    className?: string;
    /** Drawn before the items. */
    children?: ReactNode;
}): JSX.Element {
    // The keys to draw; null draws everything.
    const [visible, setVisible] = useState<ReadonlySet<string> | null>(() =>
        items.length < MIN_ITEMS ? null : new Set()
    );
    const partial = visible !== null;

    // Runs once the elements are placed and before they are painted.
    const measure = useCallback((container: HTMLDivElement | null): void => {
        const spaces =
            container?.querySelectorAll<HTMLElement>(":scope > [data-space]") ??
            [];
        const onScreen = new Set<string>();
        for (const node of spaces) {
            const { top, bottom } = node.getBoundingClientRect();
            if (bottom > -MARGIN_PX && top < window.innerHeight + MARGIN_PX)
                onScreen.add(node.dataset.space ?? "");
        }
        if (onScreen.size > 0) setVisible(onScreen);
    }, []);

    useEffect(() => {
        if (!partial) return;
        let frame = 0;
        let task: ReturnType<typeof setTimeout> | undefined;
        const cancel = afterFirstPaint(() => {
            // On later screens the first paint is long past: wait for this one.
            frame = requestAnimationFrame(() => {
                task = setTimeout(() =>
                    startTransition(() => setVisible(null))
                );
            });
        });
        return () => {
            cancel();
            cancelAnimationFrame(frame);
            clearTimeout(task);
        };
    }, [partial]);

    return (
        <div ref={measure} className={className}>
            {children}
            {items.map(({ key, content, space }) =>
                visible === null || space === null || visible.has(key) ? (
                    <Fragment key={key}>{content}</Fragment>
                ) : (
                    <div key={key} data-space={key} aria-hidden>
                        {space}
                    </div>
                )
            )}
        </div>
    );
}
