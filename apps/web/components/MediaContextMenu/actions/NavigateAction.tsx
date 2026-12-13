import type { JSX } from "react";
import { useRouter } from "next/navigation";
import {
    EMediaType,
    getSearchAlbumPath,
    isList,
    isSearchResult,
} from "@rockit/shared";
import { ExternalLink } from "lucide-react";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function NavigateAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element {
    const router = useRouter();

    const label =
        media.type === EMediaType.Album
            ? vocabulary.GO_TO_ALBUM
            : media.type === EMediaType.Artist
              ? vocabulary.GO_TO_ARTIST
              : vocabulary.OPEN_LIST;

    const navigate = (): void => {
        if (isSearchResult(media)) {
            const albumPath = getSearchAlbumPath(media);
            if (albumPath) router.push(albumPath);
        } else if (isList(media) || media.type === EMediaType.Artist) {
            router.push(media.url);
        }
    };

    return (
        <ContextMenuOption onClick={navigate}>
            <ExternalLink className="h-5 w-5" />
            {label}
        </ContextMenuOption>
    );
}
