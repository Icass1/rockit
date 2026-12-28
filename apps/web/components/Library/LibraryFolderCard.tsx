"use client";

import { useState, type JSX } from "react";
import Link from "next/link";
import type { LibraryFolderResponse } from "@/dto";
import { LibraryFolderArtwork } from "@rockit/ui";
import {
    FolderOutput,
    Heart,
    Pencil,
    Share2,
    SquareCheck,
    SquareDashed,
    Trash2,
} from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { likeFolderSongs } from "@/lib/services/likeFolderSongs";
import { libraryFolderUrl } from "@/lib/utils/libraryFolderUrl";
import FolderShareDialog from "@/components/Library/FolderShareDialog";
import { LibraryFolderDragSurface } from "@/components/Library/LibraryDragDrop";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { useLibrarySelection } from "@/components/Library/LibrarySelectionContext";
import MoveToFolderAction from "@/components/Library/MoveToFolderAction";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import ContextMenuContent from "@/components/ui/ContextMenu/Content";
import ContextMenu from "@/components/ui/ContextMenu/ContextMenu";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";
import ContextMenuTrigger from "@/components/ui/ContextMenu/Trigger";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

/** A folder among the other cards of the library, the same size as a cover. */
export function LibraryFolderCard({
    folder,
}: {
    folder: LibraryFolderResponse;
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const [sharing, setSharing] = useState(false);
    const library = useLibraryFoldersContext();
    const { selectionMode, selectedFolders, toggleFolder } =
        useLibrarySelection();
    if (!library) return null;
    if (selectionMode) {
        const selected = selectedFolders.includes(folder.publicId);
        const Check = selected ? SquareCheck : SquareDashed;
        return (
            <button
                type="button"
                aria-pressed={selected}
                className="relative w-full min-w-0"
                onClick={() => toggleFolder(folder.publicId)}
            >
                <LibraryFolderArtwork
                    covers={library.covers.get(folder.publicId) ?? []}
                    color={folder.color}
                />
                <span className="mt-1 block truncate text-center font-semibold">
                    {folder.name}
                </span>
                <Check className="bg-backdrop/60 pointer-events-none absolute top-2 right-2 size-5 rounded" />
            </button>
        );
    }
    return (
        <LibraryFolderDragSurface folder={folder} className="w-full min-w-0">
            <ContextMenu>
                <ContextMenuTrigger>
                    <div className="library-item play-target relative flex flex-col transition-transform select-none [-webkit-touch-callout:none]">
                        <Link
                            href={libraryFolderUrl(folder.publicId)}
                            prefetch
                            aria-label={folder.name}
                        >
                            <div className="play-collection relative overflow-hidden rounded-md">
                                <LibraryFolderArtwork
                                    covers={
                                        library.covers.get(folder.publicId) ??
                                        []
                                    }
                                    color={folder.color}
                                />
                            </div>
                            <p className="mt-1 truncate text-center font-semibold">
                                {folder.name}
                            </p>
                        </Link>
                        <CollectionPlay
                            id={"folder:" + folder.publicId}
                            name={folder.name}
                            onPlay={() =>
                                rockIt.libraryPlaybackManager.toggleFolder(
                                    folder.publicId
                                )
                            }
                        />
                    </div>
                </ContextMenuTrigger>
                <ContextMenuContent title={folder.name}>
                    <ContextMenuOption onClick={() => setSharing(true)}>
                        <Share2 className="size-5" />
                        {vocabulary.SHARE}
                    </ContextMenuOption>
                    <ContextMenuOption
                        onClick={() => library.editFolder(folder)}
                    >
                        <Pencil className="h-5 w-5" />
                        {vocabulary.LIBRARY_EDIT_FOLDER}
                    </ContextMenuOption>
                    <MoveToFolderAction
                        item={{
                            kind: "folder",
                            publicId: folder.publicId,
                            name: folder.name,
                        }}
                    />
                    {!library.isEmpty(folder) && (
                        <>
                            <ContextMenuOption
                                onClick={() =>
                                    void likeFolderSongs(
                                        library.contents(folder.publicId)
                                    )
                                }
                            >
                                <Heart className="size-5" />
                                {vocabulary.COLLECTION_LIKE_ALL}
                            </ContextMenuOption>
                            <ContextMenuOption
                                onClick={() => {
                                    if (
                                        window.confirm(
                                            vocabulary.LIBRARY_DISSOLVE_CONFIRM
                                        )
                                    )
                                        void library.deleteFolder(folder);
                                }}
                            >
                                <FolderOutput className="size-5" />
                                {vocabulary.LIBRARY_DISSOLVE}
                            </ContextMenuOption>
                        </>
                    )}
                    {library.isEmpty(folder) && (
                        <ContextMenuOption
                            onClick={() => void library.deleteFolder(folder)}
                        >
                            <Trash2 className="h-5 w-5" />
                            {vocabulary.LIBRARY_DELETE_EMPTY_FOLDER}
                        </ContextMenuOption>
                    )}
                </ContextMenuContent>
            </ContextMenu>
            {sharing && (
                <FolderShareDialog
                    folder={folder}
                    onClose={() => setSharing(false)}
                />
            )}
        </LibraryFolderDragSurface>
    );
}
