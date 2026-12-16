"use client";

import { useContext, useEffect, useState, type JSX } from "react";
import {
    syncBootstrapView,
    SyncClientContext,
    useSyncStatus,
} from "@rockit/ui/headless/sync";
import { SyncBootstrapScreen } from "@rockit/ui/primitives/SyncBootstrapScreen";
import { SyncDiagnosticsPanel } from "@rockit/ui/primitives/SyncDiagnosticsPanel";
import { SyncRejectionToast } from "@rockit/ui/primitives/SyncRejectionToast";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";

/** ``localStorage`` key that shows the sync panel in development builds. */
const DIAGNOSTICS_KEY = "rockit:sync-diagnostics";

/** Whether this development build shows the sync diagnostics panel. */
function useDiagnosticsEnabled(): boolean {
    const [enabled, setEnabled] = useState(false);
    useEffect(() => {
        if (process.env.NODE_ENV === "production") return;
        const read = (): void =>
            setEnabled(window.localStorage.getItem(DIAGNOSTICS_KEY) === "on");
        read();
        window.addEventListener("storage", read);
        return () => window.removeEventListener("storage", read);
    }, []);
    return enabled;
}

function SyncBootstrapOverlay(): JSX.Element | null {
    const vocabulary = useVocabulary();
    const locale = useLanguage();
    const view = syncBootstrapView(useSyncStatus(), vocabulary, locale);
    if (!view) return null;
    return (
        <div className="bg-background fixed inset-0 top-24 bottom-24 left-12 z-30 flex">
            <SyncBootstrapScreen vocabulary={vocabulary} locale={locale} />
        </div>
    );
}

function SyncClientShell(): JSX.Element {
    const vocabulary = useVocabulary();
    const diagnostics = useDiagnosticsEnabled();
    return (
        <>
            <SyncBootstrapOverlay />
            {/* Sits just above the footer; the toast positions itself in it. */}
            <div className="pointer-events-none fixed right-0 bottom-24 left-12 z-50 h-0">
                <div className="pointer-events-auto">
                    <SyncRejectionToast vocabulary={vocabulary} />
                </div>
            </div>
            {diagnostics && (
                <div className="fixed right-4 bottom-28 z-50 w-64">
                    <SyncDiagnosticsPanel vocabulary={vocabulary} />
                </div>
            )}
        </>
    );
}

/**
 * The sync engine's app-wide UI: the first-login screen, the rejection toast
 * and, in development builds, the diagnostics panel. Renders nothing until
 * the signed-in user's client exists.
 */
export default function SyncShell(): JSX.Element | null {
    const client = useContext(SyncClientContext);
    return client ? <SyncClientShell /> : null;
}
