import type { JSX } from "react";
import { useRouter } from "next/navigation";
import { isSearchResult, isSongWithAlbum } from "@rockit/shared";
import { ExternalLink } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function GoToAlbumAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element | null {
    const router = useRouter();

    if (isSearchResult(media) || !isSongWithAlbum(media)) return null;

    const goToAlbum = (): void => {
        // The menu can be opened from the full player, which covers the page.
        rockIt.playerUIManager.hide();
        router.push(media.album.url);
    };

    return (
        <ContextMenuOption onClick={goToAlbum}>
            <ExternalLink className="h-5 w-5" />
            {vocabulary.GO_TO_ALBUM}
        </ContextMenuOption>
    );
}
