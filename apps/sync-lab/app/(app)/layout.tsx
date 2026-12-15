import type { JSX, ReactNode } from "react";
import { SyncProvider } from "@/components/SyncProvider";

export default function AppLayout({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    return <SyncProvider>{children}</SyncProvider>;
}
