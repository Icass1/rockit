import { getRockIt } from "@/rockit/rockitRef";
import { createAtom, type ReadonlyAtom } from "@/lib/store";

/** "Play library": the shared queue generation builds the queue; this tracks loading. */
export class LibraryPlaybackManager {
    private readonly loading = createAtom(false);

    get loadingAtom(): ReadonlyAtom<boolean> {
        return this.loading.getReadonlyAtom();
    }

    async playAsync(): Promise<void> {
        if (this.loading.get()) return;
        this.loading.set(true);
        try {
            await getRockIt().queueManager.startQueue({ source: "library" });
        } catch {
            const { notificationManager, vocabularyManager } = getRockIt();
            notificationManager.notifyError(
                vocabularyManager.vocabulary.ERROR_GETTING_QUEUE
            );
        } finally {
            this.loading.set(false);
        }
    }
}
