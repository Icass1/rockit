import { useContext, type JSX } from "react";
import { isSearchResult } from "@rockit/shared";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { Library } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export function AddToLibraryAction({
    media,
    vocabulary,
    loading,
    setLoading,
}: ActionComponentProps): JSX.Element {
    const client = useContext(SyncClientContext);
    const addToLibrary = async (): Promise<void> => {
        if (!client) return;
        setLoading(true);
        try {
            await rockIt.libraryManager.addMediaToLibrary(client, media);
        } finally {
            setLoading(false);
        }
    };

    return (
        <ContextMenuOption onClick={addToLibrary} disable={loading || !client}>
            <Library className="h-5 w-5" />
            {isSearchResult(media)
                ? vocabulary.SEARCH_ADD_TO_LIBRARY_FROM.replace(
                      "{provider}",
                      media.provider
                  )
                : vocabulary.ADD_TO_LIBRARY}
        </ContextMenuOption>
    );
}

export function RemoveFromLibraryAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element {
    const client = useContext(SyncClientContext);
    const removeFromLibrary = (): void => {
        if (client && !isSearchResult(media))
            rockIt.libraryManager.removeFromLibrary(client, media.publicId);
    };

    return (
        <ContextMenuOption onClick={removeFromLibrary} disable={!client}>
            <Library className="h-5 w-5" />
            {vocabulary.REMOVE_FROM_LIBRARY}
        </ContextMenuOption>
    );
}
