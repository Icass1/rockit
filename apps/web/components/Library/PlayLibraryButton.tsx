import type { JSX } from "react";
import { useStore } from "@nanostores/react";
import { LoaderCircle, Pause, Shuffle } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/** Plays the whole library, or one folder with everything inside it. */
export default function PlayLibraryButton({
    folderId,
}: {
    folderId?: string;
}): JSX.Element {
    const list = folderId ? "folder:" + folderId : "library";
    const $vocabulary = useVocabulary();
    const loading = useStore(rockIt.libraryPlaybackManager.loadingAtom);
    const playingLibrary =
        useStore(rockIt.queueManager.currentListAtom) === list;
    const $playing = useStore(rockIt.mediaPlayerManager.playingAtom);

    const canPause = playingLibrary && $playing;
    const label = canPause ? $vocabulary.PAUSE : $vocabulary.LIBRARY_PLAY_ALL;

    const handleClick = (): void => {
        if (playingLibrary && $playing) rockIt.mediaPlayerManager.pause();
        else if (playingLibrary) rockIt.mediaPlayerManager.play();
        else void rockIt.libraryPlaybackManager.playAsync(list, folderId);
    };

    return (
        <button
            type="button"
            aria-busy={loading}
            aria-label={label}
            disabled={loading}
            onClick={handleClick}
            title={label}
            className="text-on-media from-primary to-brand-light shadow-player-action grid size-8 shrink-0 cursor-pointer place-items-center rounded-full bg-linear-to-r p-0 leading-none transition-transform disabled:cursor-wait md:hover:scale-105"
        >
            {loading ? (
                <LoaderCircle
                    className="size-4 motion-safe:animate-spin"
                    aria-hidden="true"
                />
            ) : canPause ? (
                <Pause className="size-4 fill-current" aria-hidden="true" />
            ) : (
                <Shuffle className="size-4" aria-hidden="true" />
            )}
        </button>
    );
}
