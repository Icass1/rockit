import { useContext, type JSX } from "react";
import { isSearchResult, type TMedia } from "@rockit/shared";
import { playlistCommands } from "@rockit/shared/lib/sync/domain/commands/playlistCommands";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { Radio } from "lucide-react";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { useNavigate } from "@/components/Device/DeviceNavigation";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

const SIMILAR_SONGS_PLAYLIST_LIMIT = 20;

/** "Similar to this Song" — builds a new playlist from Rockit's own
 * /related endpoint (co-occurrence + Last.fm discovery), Spotify Song
 * Radio style. Only uses already-downloaded matches; Last.fm suggestions
 * not yet in this library are skipped here (they need a download step). */
export default function SimilarSongsAction({
    media,
    vocabulary,
    loading,
    setLoading,
}: ActionComponentProps): JSX.Element | null {
    const navigate = useNavigate();
    const client = useContext(SyncClientContext);

    if (isSearchResult(media) || (media as TMedia).type !== "song") return null;

    const songMedia = media as TMedia & {
        type: "song";
        publicId: string;
        name: string;
    };

    const handleClick = async (): Promise<void> => {
        if (!client) return;
        setLoading(true);
        try {
            const relatedRes = await Http.getRelatedSongs(
                songMedia.publicId,
                SIMILAR_SONGS_PLAYLIST_LIMIT
            );
            if (!relatedRes.isOk() || relatedRes.result.songs.length === 0) {
                rockIt.notificationManager.notifyError(
                    vocabulary.NO_SIMILAR_SONGS_FOUND
                );
                return;
            }

            // The playlist and its songs exist on this device at once; the
            // server applies the mutations in order.
            const playlistPublicId = playlistCommands.create(
                client,
                `${vocabulary.SIMILAR_TO_SONG_PLAYLIST_PREFIX} ${songMedia.name}`
            );
            for (const song of relatedRes.result.songs)
                playlistCommands.addMedia(
                    client,
                    playlistPublicId,
                    song.publicId,
                    "song"
                );

            rockIt.notificationManager.notifySuccess(
                vocabulary.SIMILAR_SONGS_PLAYLIST_CREATED
            );
            navigate(`/playlist/${playlistPublicId}`);
        } catch {
            rockIt.notificationManager.notifyError(
                vocabulary.ERROR_CREATING_PLAYLIST
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <ContextMenuOption onClick={handleClick} disable={loading}>
            <Radio />
            {vocabulary.SIMILAR_TO_SONG}
        </ContextMenuOption>
    );
}
