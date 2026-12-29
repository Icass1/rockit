"use client";

import { useId, useState, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { libraryFolderPath } from "@rockit/ui/headless/libraryFolderTree";
import { FolderInput, ListPlus, Shuffle } from "lucide-react";
import type { TMedia } from "@/models/types/media";
import { rockIt } from "@/lib/rockit/rockIt";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { useLibrarySelection } from "@/components/Library/LibrarySelectionContext";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Dialog } from "@/components/ui/Dialog";

const action =
    "hover:bg-accent grid size-9 place-items-center rounded-full disabled:opacity-40";
const choice =
    "hover:bg-accent block w-full rounded-lg px-3 py-2 text-left break-words";
export default function SelectionActions({
    items,
}: {
    items: TMedia[];
}): JSX.Element {
    const v = useVocabulary();
    const library = useLibraryFoldersContext();
    const { selectedFolders, clearSelection, toggleSelection } =
        useLibrarySelection();
    const playlists = useStore(rockIt.playlistManager.playlistsAtom);
    const loading = useStore(rockIt.libraryPlaybackManager.loadingAtom);
    const [picker, setPicker] = useState<"folder" | "playlist">();
    const [busy, setBusy] = useState(false);
    const title = useId();
    const mediaOnly = !selectedFolders.length && !!items.length;
    const canAdd = mediaOnly && items.every((item) => item.type !== "playlist");
    const destinations =
        mediaOnly && library
            ? [null, ...library.folders.map((f) => f.publicId)].filter((id) =>
                  items.every((item) =>
                      library.canMove(
                          {
                              kind: "media",
                              publicId: item.publicId,
                              name: item.name,
                          },
                          id
                      )
                  )
              )
            : [];
    const choose = async (id: string | null): Promise<void> => {
        if (busy || !library) return;
        setBusy(true);
        try {
            if (picker === "folder") {
                if (
                    !(await library.moveSelection(
                        items.map((item) => item.publicId),
                        id
                    ))
                )
                    return;
            } else {
                const target = playlists.find((p) => p.publicId === id);
                const session = rockIt.userManager.sessionAtom.get();
                if (!target || !session) return;
                for (const item of items) {
                    if (rockIt.userManager.sessionAtom.get() !== session)
                        return;
                    const result =
                        await rockIt.playlistManager.addMediaToPlaylist(
                            item,
                            target
                        );
                    if (!result.isOk()) throw new Error(result.message);
                    toggleSelection(item);
                }
                rockIt.notificationManager.notifySuccess(v.ADDED_TO_PLAYLIST);
            }
            clearSelection();
        } catch {
            rockIt.notificationManager.notifyError(v.ERROR);
        } finally {
            setBusy(false);
            setPicker(undefined);
        }
    };
    return (
        <>
            <button
                type="button"
                className={action}
                aria-label={v.PIP_SHUFFLE}
                title={v.PIP_SHUFFLE}
                disabled={!items.length || loading}
                onClick={() =>
                    void rockIt.libraryPlaybackManager.playMediasAsync(
                        "selection:" + Date.now(),
                        items
                    )
                }
            >
                <Shuffle size={18} />
            </button>
            {destinations.length > 0 && (
                <button
                    type="button"
                    className={action}
                    aria-label={v.LIBRARY_MOVE_TO_FOLDER}
                    title={v.LIBRARY_MOVE_TO_FOLDER}
                    onClick={() => setPicker("folder")}
                >
                    <FolderInput size={18} />
                </button>
            )}
            {canAdd && (
                <button
                    type="button"
                    className={action}
                    aria-label={v.ADD_MEDIA_TO_PLAYLIST}
                    title={v.ADD_MEDIA_TO_PLAYLIST}
                    onClick={() => setPicker("playlist")}
                >
                    <ListPlus size={18} />
                </button>
            )}
            {picker && library && (
                <Dialog
                    open
                    size="sm"
                    titleId={title}
                    onClose={() => {
                        if (!busy) setPicker(undefined);
                    }}
                >
                    <h2 id={title} className="mb-3 font-semibold">
                        {picker === "folder"
                            ? v.LIBRARY_MOVE_TO_FOLDER
                            : v.ADD_MEDIA_TO_PLAYLIST}
                    </h2>
                    <div
                        className="max-h-[55vh] overflow-y-auto"
                        aria-busy={busy}
                    >
                        {picker === "folder"
                            ? destinations.map((id) => (
                                  <button
                                      type="button"
                                      disabled={busy}
                                      className={choice}
                                      key={id ?? "root"}
                                      onClick={() => void choose(id)}
                                  >
                                      {id
                                          ? libraryFolderPath(
                                                library.folders,
                                                id
                                            )
                                                .map((f) => f.name)
                                                .join(" / ")
                                          : v.LIBRARY}
                                  </button>
                              ))
                            : playlists.length
                              ? playlists.map((p) => (
                                    <button
                                        type="button"
                                        disabled={busy}
                                        key={p.publicId}
                                        className={choice}
                                        onClick={() => void choose(p.publicId)}
                                    >
                                        {p.name}
                                    </button>
                                ))
                              : v.NO_PLAYLISTS}
                    </div>
                </Dialog>
            )}
        </>
    );
}
