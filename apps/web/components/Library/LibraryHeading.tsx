"use client";

import { Fragment, type JSX } from "react";
import Link from "next/link";
import { libraryFolderPath } from "@rockit/ui/headless/libraryFolderTree";
import { libraryFolderUrl } from "@/lib/utils/libraryFolderUrl";
import { LibraryFolderDropZone } from "@/components/Library/LibraryDragDrop";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

/** The page title, which grows into the path of the open folder. */
export function LibraryHeading({
    className = "",
}: {
    className?: string;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const library = useLibraryFoldersContext();
    const path = library
        ? libraryFolderPath(library.folders, library.folderId)
        : [];
    return (
        <h1
            className={`text-foreground-strong flex min-w-0 flex-wrap items-baseline gap-x-3 font-bold select-none ${className}`}
        >
            {library?.folderId ? (
                <LibraryFolderDropZone folderId={null}>
                    <Link href="/library" className="hover:text-primary">
                        {vocabulary.LIBRARY}
                    </Link>
                </LibraryFolderDropZone>
            ) : (
                vocabulary.LIBRARY
            )}
            {path.map((folder, index) => (
                <Fragment key={folder.publicId}>
                    <span
                        aria-hidden
                        className="text-muted-foreground font-light"
                    >
                        /
                    </span>
                    {index === path.length - 1 ? (
                        <span
                            aria-current="page"
                            className="max-w-full truncate font-light"
                        >
                            {folder.name}
                        </span>
                    ) : (
                        <LibraryFolderDropZone
                            folderId={folder.publicId}
                            className="max-w-full min-w-0"
                        >
                            <Link
                                href={libraryFolderUrl(folder.publicId)}
                                className="hover:text-primary block truncate font-light"
                            >
                                {folder.name}
                            </Link>
                        </LibraryFolderDropZone>
                    )}
                </Fragment>
            ))}
        </h1>
    );
}
