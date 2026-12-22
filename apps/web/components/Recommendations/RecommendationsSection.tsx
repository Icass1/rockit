"use client";

import { useCallback, type JSX } from "react";
import type {
    BaseSearchResultsItem,
    BaseSongWithAlbumResponse,
    SongListResponse,
} from "@/dto";
import { EMediaContextLocation, isDiscoverItemInLibrary } from "@rockit/shared";
import { Download, Play } from "lucide-react";
import { isDownloadable, isQueueable } from "@/models/types/media";
import useMedia from "@/hooks/useMedia";
import { rockIt } from "@/lib/rockit/rockIt";
import MediaContextMenu from "@/components/MediaContextMenu/MediaContextMenu";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import RecommendationArtwork from "@/components/Recommendations/RecommendationArtwork";
import ContextMenuContent from "@/components/ui/ContextMenu/Content";
import ContextMenu from "@/components/ui/ContextMenu/ContextMenu";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";
import ContextMenuTrigger from "@/components/ui/ContextMenu/Trigger";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

/** Queue identifier used when playing straight from a recommendation card
 * (BentoSection uses "bento" the same way). */
const RECOMMENDATIONS_QUEUE_ID = "recommendations";

/** A song already in this Rockit instance. Behaves exactly like a row in a
 * playlist: click downloads it when missing, otherwise plays it; right-click
 * opens the standard media menu (add to playlist, queue, library…). */
function KnownSongCard({
    song: _song,
    queue,
}: {
    song: BaseSongWithAlbumResponse;
    queue: BaseSongWithAlbumResponse[];
}): JSX.Element {
    const $song = useMedia(_song);
    const $vocabulary = useVocabulary();

    const downloaded = !isDownloadable($song) || $song.downloaded === true;

    const handleClick = useCallback((): void => {
        if (!downloaded) {
            rockIt.downloaderManager.downloadMediaAsync(
                [$song.publicId],
                $song.name
            );
            return;
        }

        rockIt.queueManager.setMedia(
            queue.filter(isQueueable),
            RECOMMENDATIONS_QUEUE_ID
        );
        rockIt.queueManager.moveToMedia($song.publicId);
        rockIt.mediaPlayerManager.play();
    }, [$song, queue, downloaded]);

    return (
        <MediaContextMenu
            media={$song}
            location={EMediaContextLocation.HOME}
            onPlay={handleClick}
        >
            <RecommendationCard
                name={$song.name}
                id={$song.publicId}
                imageUrl={$song.imageUrl}
                artistNames={$song.artists.map((a): string => a.name)}
                dimmed={!downloaded}
                hint={!downloaded ? $vocabulary.CLICK_TO_DOWNLOAD : undefined}
                onClick={handleClick}
            />
        </MediaContextMenu>
    );
}

/** An external discovery suggestion from Last.fm shown as-is.
 * Tapping one starts the single on-demand search+download; suggestions the
 * instance already has downloaded (flagged in the backend with
 * downloaded=true + publicId) play right away. */
function DiscoverCard({ item }: { item: BaseSearchResultsItem }): JSX.Element {
    const $vocabulary = useVocabulary();
    const inLibrary = isDiscoverItemInLibrary(item);

    const handleClick = useCallback((): void => {
        if (inLibrary && item.publicId) {
            rockIt.mediaManager
                .getMedia(item.publicId)
                .then((mediaResult): void => {
                    if (!mediaResult.isOk()) {
                        rockIt.notificationManager.notifyError(
                            mediaResult.message
                        );
                        return;
                    }
                    const song = mediaResult.result.media;
                    if (!isQueueable(song)) return;

                    rockIt.queueManager.setMedia(
                        [song],
                        RECOMMENDATIONS_QUEUE_ID
                    );
                    rockIt.queueManager.moveToMedia(song.publicId);
                    rockIt.mediaPlayerManager.play();
                });
            return;
        }

        rockIt.downloaderManager.downloadDiscoverSuggestionAsync(
            item.artists[0]?.name ?? "",
            item.name
        );
    }, [inLibrary, item]);

    const card = (
        <RecommendationCard
            name={item.name}
            id={item.publicId}
            imageUrl={item.imageUrl}
            artworkProvider={item.provider}
            artistNames={item.artists.map((a): string => a.name)}
            dimmed={!inLibrary}
            hint={!inLibrary ? $vocabulary.CLICK_TO_DOWNLOAD : undefined}
            onClick={handleClick}
        />
    );

    // Unresolved discovery still has a valid action: the same on-demand
    // search/download used by tapping it. Never send an empty provider URL.
    if (!item.providerUrl)
        return (
            <ContextMenu>
                <ContextMenuTrigger>{card}</ContextMenuTrigger>
                <ContextMenuContent
                    cover={item.imageUrl}
                    title={item.name}
                    description={item.artists
                        .map((artist) => artist.name)
                        .join(", ")}
                >
                    <ContextMenuOption onClick={handleClick}>
                        {inLibrary ? (
                            <Play className="size-5" />
                        ) : (
                            <Download className="size-5" />
                        )}
                        {inLibrary ? $vocabulary.PLAY : $vocabulary.DOWNLOAD}
                    </ContextMenuOption>
                </ContextMenuContent>
            </ContextMenu>
        );

    return (
        <MediaContextMenu
            media={item}
            location={EMediaContextLocation.SEARCH}
            openOnLeftClick={false}
        >
            {card}
        </MediaContextMenu>
    );
}

function RecommendationCard({
    id,
    name,
    imageUrl,
    artworkProvider = "",
    artistNames,
    dimmed,
    hint,
    onClick,
}: {
    id?: string | null;
    name: string;
    imageUrl: string;
    artworkProvider?: string;
    artistNames: string[];
    dimmed: boolean;
    hint?: string;
    onClick?: () => void;
}): JSX.Element {
    const vocabulary = useVocabulary();
    return (
        <div
            className={`play-target group relative w-36 flex-none cursor-pointer md:w-48 ${dimmed ? "opacity-50" : ""}`}
            onClick={() => {
                if (!toggleCurrent(id)) onClick?.();
            }}
        >
            <PlaybackArt id={id} download={dimmed}>
                <RecommendationArtwork
                    src={imageUrl}
                    provider={artworkProvider}
                    artist={artistNames[0]}
                    track={name}
                    size={350}
                    className="aspect-square w-full rounded-lg object-cover select-none"
                    alt={vocabulary.COVER_OF.replace("{name}", name)}
                />
            </PlaybackArt>
            {hint && (
                <p className="border-foreground-strong bg-backdrop text-foreground-strong absolute top-1/2 left-1/2 hidden -translate-x-1/2 -translate-y-1/2 rounded-md border px-2 py-1 text-center text-sm font-semibold group-hover:block">
                    {hint}
                </p>
            )}
            <span className="mt-2 block truncate text-center font-semibold">
                {name}
            </span>
            <span className="text-muted-foreground block truncate text-center text-sm">
                {artistNames.join(", ")}
            </span>
        </div>
    );
}

/** Horizontal carousel of recommended songs, mirroring how search results are
 * presented so every card offers the same actions. Rendering is decoupled from
 * how the backend picks the songs — swapping the algorithm never touches this. */
export default function RecommendationsSection({
    title,
    songs,
    discover = [],
    discoverProvider = null,
    discoverStatus = "disabled",
}: {
    title: string;
    songs: BaseSongWithAlbumResponse[];
    discover?: BaseSearchResultsItem[];
    discoverProvider?: string | null;
    discoverStatus?: SongListResponse["discoverStatus"];
}): JSX.Element | null {
    const $vocabulary = useVocabulary();

    if (songs.length === 0 && discover.length === 0) return null;

    const discoverTitle = discoverProvider
        ? `${$vocabulary.PLAYER_DISCOVER_TITLE} · ${discoverProvider}`
        : $vocabulary.PLAYER_DISCOVER_TITLE;

    return (
        <section className="text-foreground-strong py-2 md:py-6 md:pl-12">
            <h2 className="px-5 text-left text-2xl font-bold md:px-0 md:text-3xl">
                {title}
            </h2>
            {discover.length === 0 && songs.length > 0 && (
                <div className="relative flex items-center gap-4 overflow-x-auto px-8 py-4 md:pr-14 md:pl-4">
                    {songs.map((song): JSX.Element => (
                        <KnownSongCard
                            key={song.publicId}
                            song={song}
                            queue={songs}
                        />
                    ))}
                </div>
            )}
            {discover.length > 0 && (
                <>
                    <h3 className="text-muted-foreground px-5 text-left text-lg font-semibold md:px-0">
                        {discoverTitle}
                    </h3>
                    <div className="relative flex items-center gap-4 overflow-x-auto px-8 py-4 md:pr-14 md:pl-4">
                        {discover.map((item): JSX.Element => (
                            <DiscoverCard
                                key={
                                    item.providerUrl ||
                                    `${item.artists[0]?.name ?? ""}-${item.name}`
                                }
                                item={item}
                            />
                        ))}
                    </div>
                </>
            )}
            {discoverStatus === "unavailable" && (
                // Shown inline once per section, never as a toast, so a
                // flaky external service does not spam the user.
                <p className="text-subtle-foreground px-5 text-left text-xs md:px-0">
                    {$vocabulary.DISCOVER_UNAVAILABLE}
                </p>
            )}
        </section>
    );
}
