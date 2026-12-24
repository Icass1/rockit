import { useMemo, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { LoaderCircle, Pause, Shuffle } from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import type { ILibraryView } from "@/models/interfaces/libraryView";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

const TAB_LABELS = {
    [EContentType.Albums]: "LIBRARY_PLAY_ALL_ALBUMS",
    [EContentType.Playlists]: "LIBRARY_PLAY_ALL_PLAYLISTS",
    [EContentType.Songs]: "LIBRARY_PLAY_ALL_SONGS",
    [EContentType.Videos]: "LIBRARY_PLAY_ALL_VIDEOS",
} as const;

/** The same media in any order is the same list, so it can be paused. */
function listedKey(medias: ILibraryView["listed"]): string {
    let hash = 0;
    for (const id of medias.map((media) => media.publicId).sort())
        for (let i = 0; i < id.length; i++)
            hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
    return `library:${(hash >>> 0).toString(36)}`;
}

/** Plays what the page is listing: its tab, folder and search. */
export default function PlayLibraryButton({
    activeType,
    folderId,
    searching,
    listed,
}: {
    activeType: EContentType;
    folderId: string | null;
    searching: boolean;
    listed: ILibraryView["listed"];
}): JSX.Element {
    // All of the library or of a folder is the list its other buttons play too.
    const whole = activeType === EContentType.All && !searching;
    const list = useMemo(
        () =>
            !whole
                ? listedKey(listed)
                : folderId
                  ? "folder:" + folderId
                  : "library",
        [whole, folderId, listed]
    );
    const $vocabulary = useVocabulary();
    const loading = useStore(rockIt.libraryPlaybackManager.loadingAtom);
    const playingLibrary =
        useStore(rockIt.queueManager.currentListAtom) === list;
    const $playing = useStore(rockIt.mediaPlayerManager.playingAtom);

    const canPause = playingLibrary && $playing;
    const label = canPause
        ? $vocabulary.PAUSE
        : searching
          ? $vocabulary.PLAY
          : activeType === EContentType.All
            ? $vocabulary.LIBRARY_PLAY_ALL
            : activeType in TAB_LABELS
              ? $vocabulary[TAB_LABELS[activeType as keyof typeof TAB_LABELS]]
              : $vocabulary.PLAY;

    const handleClick = (): void => {
        if (playingLibrary && $playing) rockIt.mediaPlayerManager.pause();
        else if (playingLibrary) rockIt.mediaPlayerManager.play();
        else if (whole)
            void rockIt.libraryPlaybackManager.playAsync(
                list,
                folderId ?? undefined
            );
        else void rockIt.libraryPlaybackManager.playMediasAsync(list, listed);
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
