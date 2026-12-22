"use client";

import { createContext, useContext, type JSX, type ReactNode } from "react";
import type { ShellSnapshot } from "@/models/interfaces/shellSnapshot";

const ShellSnapshotContext = createContext<ShellSnapshot | undefined>(
    undefined
);

export function ShellSnapshotProvider({
    snapshot,
    children,
}: {
    snapshot?: ShellSnapshot;
    children: ReactNode;
}): JSX.Element {
    return (
        <ShellSnapshotContext value={snapshot}>{children}</ShellSnapshotContext>
    );
}

/** The frame's data when this page came from the device; undefined otherwise. */
export function useShellSnapshot(): ShellSnapshot | undefined {
    return useContext(ShellSnapshotContext);
}
