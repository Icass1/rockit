import type { JSX } from "react";
import { isDownloadable, isQueueable, isSearchResult } from "@rockit/shared";
import { Play } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function PlayAction({
    media,
    vocabulary,
    listPublicId,
    loading,
    setLoading,
    onPlay,
}: ActionComponentProps): JSX.Element {
    const play = async (): Promise<void> => {
        if (loading) return;
        if (onPlay) {
            setLoading(true);
            try {
                await onPlay();
            } finally {
                setLoading(false);
            }
            return;
        }
        if (isSearchResult(media)) {
            setLoading(true);
            try {
                await rockIt.searchManager.playDownloadedSong(media);
            } finally {
                setLoading(false);
            }
            return;
        }
        if (!isSearchResult(media) && isQueueable(media)) {
            if (listPublicId) {
                void rockIt.queueManager.startQueue({
                    source: "list",
                    publicId: listPublicId,
                    startPublicId: media.publicId,
                });
                return;
            }
            void rockIt.queueManager.startQueue({
                source: "media",
                media: [media],
                listPublicId: media.publicId,
                startPublicId: media.publicId,
            });
        }
    };

    const disablePlay =
        !onPlay &&
        !isSearchResult(media) &&
        isDownloadable(media) &&
        !media.downloaded;

    return (
        <ContextMenuOption onClick={play} disable={disablePlay || loading}>
            <Play className="h-5 w-5" />
            {vocabulary.PLAY}
        </ContextMenuOption>
    );
}
