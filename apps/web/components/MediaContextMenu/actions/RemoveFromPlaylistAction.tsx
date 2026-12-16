import { useContext, type JSX } from "react";
import { isSearchResult } from "@rockit/shared";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { ListMinus } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function RemoveFromPlaylistAction({
    media,
    vocabulary,
    listPublicId,
}: ActionComponentProps): JSX.Element | null {
    const client = useContext(SyncClientContext);
    if (!listPublicId) return null;

    const removeFromPlaylist = (): void => {
        if (client && !isSearchResult(media))
            rockIt.playlistManager.removeMedia(
                client,
                listPublicId,
                media.publicId
            );
    };

    return (
        <ContextMenuOption onClick={removeFromPlaylist} disable={!client}>
            <ListMinus className="h-5 w-5" />
            {vocabulary.REMOVE_FROM_PLAYLIST}
        </ContextMenuOption>
    );
}
