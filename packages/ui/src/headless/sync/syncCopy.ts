import type {
    SyncRejection,
    SyncStatus,
} from "@rockit/shared/models/interfaces/syncEngine";
import type { Vocabulary } from "@rockit/shared/models/types/vocabulary";

const lookup = (vocabulary: Vocabulary, key: string): string | undefined =>
    (vocabulary as unknown as Record<string, string | undefined>)[key];

/**
 * The text for a rejected mutation. The server rejects with ``SYNC_<CODE>``;
 * the vocabulary explains it as ``SYNC_REJECTED_<CODE>``, and
 * ``SYNC_REJECTED`` covers codes without their own text.
 */
export function syncRejectionMessage(
    rejection: SyncRejection,
    vocabulary: Vocabulary
): string {
    const code = rejection.error.replace(/^SYNC_/, "");
    return (
        lookup(vocabulary, `SYNC_REJECTED_${code}`) ?? vocabulary.SYNC_REJECTED
    );
}

/** What the first-sync screen shows; null once the device holds the data. */
export interface SyncBootstrapView {
    title: string;
    description: string;
    /** The current step, or the progress as text. */
    detail: string;
    /** From 0 to 1 while rows arrive; null while there is nothing to measure. */
    progress: number | null;
}

/** The first-sync screen for a status, or null when it should not show. */
export function syncBootstrapView(
    status: SyncStatus,
    vocabulary: Vocabulary,
    locale: string
): SyncBootstrapView | null {
    // While the device's copy is read from storage the client cannot tell yet
    // whether it has one; showing the screen then would flash it on every start.
    if (
        status.hasData ||
        status.phase === "signed-out" ||
        status.phase === "loading"
    )
        return null;
    const base = {
        title: vocabulary.SYNC_BOOTSTRAP_TITLE,
        description: vocabulary.SYNC_BOOTSTRAP_DESCRIPTION,
    };
    switch (status.phase) {
        case "bootstrapping": {
            const percent = new Intl.NumberFormat(locale, {
                maximumFractionDigits: 0,
            }).format(Math.floor(status.progress * 100));
            return {
                ...base,
                detail: vocabulary.SYNC_BOOTSTRAP_PROGRESS.replace(
                    "{percent}",
                    percent
                ),
                progress: status.progress,
            };
        }
        case "offline":
            return {
                ...base,
                detail: vocabulary.SYNC_BOOTSTRAP_OFFLINE,
                progress: null,
            };
        case "unsupported":
            return {
                ...base,
                detail: vocabulary.SYNC_BOOTSTRAP_UNSUPPORTED,
                progress: null,
            };
        case "error":
            return {
                ...base,
                detail: vocabulary.SYNC_BOOTSTRAP_ERROR,
                progress: null,
            };
        default:
            return {
                ...base,
                detail: vocabulary.SYNC_BOOTSTRAP_CONNECTING,
                progress: null,
            };
    }
}
