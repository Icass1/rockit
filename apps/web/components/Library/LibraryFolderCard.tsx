"use client";

import type { JSX } from "react";
import Link from "next/link";
import type { LibraryFolderResponse } from "@/dto";
import { LibraryFolderArtwork } from "@rockit/ui";
import { Pencil, Trash2 } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { libraryFolderUrl } from "@/lib/utils/libraryFolderUrl";
import { LibraryFolderDragSurface } from "@/components/Library/LibraryDragDrop";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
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
    const library = useLibraryFoldersContext();
    if (!library) return null;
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
                    <ContextMenuOption
                        onClick={() => library.editFolder(folder)}
                    >
                        <Pencil className="h-5 w-5" />
                        {vocabulary.LIBRARY_RENAME_FOLDER}
                    </ContextMenuOption>
                    <MoveToFolderAction
                        item={{
                            kind: "folder",
                            publicId: folder.publicId,
                            name: folder.name,
                        }}
                    />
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
        </LibraryFolderDragSurface>
    );
}
