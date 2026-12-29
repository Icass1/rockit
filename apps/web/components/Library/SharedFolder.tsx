"use client";

import { type JSX } from "react";
import type { SharedFolderResponse } from "@/dto";
import { EMediaContextLocation } from "@rockit/shared";
import { LibraryFolderArtwork } from "@rockit/ui";
import { Shuffle } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { LibraryMediaItem } from "@/components/Library/LibraryMediaItem";
import { LibrarySelectionProvider } from "@/components/Library/LibrarySelectionContext";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Button } from "@/components/ui/Button";

export function SharedFolder({
    folder,
}: {
    folder: SharedFolderResponse;
}): JSX.Element {
    const v = useVocabulary();
    const { medias } = folder.contents;
    const covers = [
        ...new Set(medias.map((m) => m.imageUrl).filter(Boolean)),
    ].slice(0, 4);
    return (
        <LibrarySelectionProvider>
            <header className="mx-4 flex items-center gap-4 px-4 pt-5">
                <div className="w-24 shrink-0">
                    <LibraryFolderArtwork
                        covers={covers}
                        color={folder.color}
                    />
                </div>
                <h1 className="min-w-0 truncate text-2xl font-bold md:text-3xl">
                    {folder.name}
                </h1>
                {!!medias.length && (
                    <Button
                        size="icon"
                        className="rounded-full"
                        aria-label={v.PIP_SHUFFLE}
                        title={v.PIP_SHUFFLE}
                        onClick={() =>
                            void rockIt.libraryPlaybackManager.playMediasAsync(
                                "shared-folder:" + Date.now(),
                                medias
                            )
                        }
                    >
                        <Shuffle size={18} />
                    </Button>
                )}
            </header>
            {medias.length ? (
                <div className="library-grid mx-4 p-4">
                    {medias.map((media) => (
                        <LibraryMediaItem
                            key={media.publicId}
                            media={media}
                            variant="card"
                            location={EMediaContextLocation.HOME}
                        />
                    ))}
                </div>
            ) : (
                <p className="text-muted-foreground p-8">{v.NO_MEDIA_FOUND}</p>
            )}
        </LibrarySelectionProvider>
    );
}
