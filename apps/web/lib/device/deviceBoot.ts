import {
    NavigationPinResponseSchema,
    QueueResponseSchema,
    SessionResponseSchema,
    VocabularyResponseSchema,
} from "@/dto";
import type { DeviceBootState } from "@/models/interfaces/deviceBoot";
import { fallbackVocabulary } from "@/lib/i18n/vocabulary";
import {
    loadSessionOffline,
    loadShellOffline,
    loadVocabularyOffline,
} from "@/lib/offline/db";
import { preloadSyncStorage } from "@/lib/runtime/webSyncAdapters";
import { parseTheme } from "@/lib/theme";

let started: Promise<DeviceBootState | null> | undefined;

/** Marks the app shell's document; its inline script sets it before any other. */
export const SHELL_MARK = "appShell";

/** ``loadDeviceBoot``, once per document. */
export function startDeviceBoot(): Promise<DeviceBootState | null> {
    started ??= loadDeviceBoot().catch(() => null);
    return started;
}

/**
 * Read what the app shell starts from, or null when nobody is signed in on
 * this device. Records written by another version are checked and left out
 * when they no longer fit.
 */
async function loadDeviceBoot(): Promise<DeviceBootState | null> {
    const [storedSession, storedVocabulary] = await Promise.all([
        loadSessionOffline(),
        loadVocabularyOffline(),
    ]);
    const session = SessionResponseSchema.safeParse(storedSession);
    if (!session.success) return null;
    // Read the synced copy while React starts; the sync client picks it up.
    preloadSyncStorage(session.data.publicId);
    const shell = await loadShellOffline(session.data.username);
    const vocabulary = VocabularyResponseSchema.safeParse(storedVocabulary);
    const queue = QueueResponseSchema.safeParse(shell?.queue);
    const pins = NavigationPinResponseSchema.array().safeParse(shell?.pins);
    return {
        session: session.data,
        vocabulary: vocabulary.success ? vocabulary.data : fallbackVocabulary,
        theme: parseTheme(session.data.theme),
        queue: queue.success ? queue.data : undefined,
        pins: pins.success ? pins.data : [],
    };
}

// The shell's scripts run before React hydrates it: read meanwhile.
if (
    typeof document !== "undefined" &&
    document.documentElement.dataset[SHELL_MARK]
)
    void startDeviceBoot();
