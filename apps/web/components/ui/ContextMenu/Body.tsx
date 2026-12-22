"use client";

import { useState, type JSX, type ReactNode } from "react";
import { useContextMenu } from "@/components/ui/ContextMenu/context";

/**
 * What a menu needs only once someone opens it. Lists render one menu per
 * item, so nothing in here exists until the first opening; it then stays, as
 * the dialogs a menu opens outlive it.
 */
export default function ContextMenuBody({
    children,
}: {
    children: ReactNode;
}): JSX.Element | null {
    const { _contextMenuOpen } = useContextMenu();
    const [opened, setOpened] = useState(false);
    if (_contextMenuOpen && !opened) setOpened(true);
    return opened || _contextMenuOpen ? <>{children}</> : null;
}
