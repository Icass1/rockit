"use client";

import { useState, type DragEvent, type HTMLAttributes, type JSX } from "react";
import type { LibraryOrganizationControl } from "@rockit/ui/headless/useLibraryOrganization";
import { Folder, FolderInput, FolderPlus } from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";
import {
    AlbumRow,
    PlaylistRow,
    SongRow,
    StationRow,
    VideoRow,
} from "@/components/Library/LibraryRows";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

const dragType = "application/x-rockit-library-item";

function MediaRow({
    media,
}: {
    media: TFilteredLibrary[keyof TFilteredLibrary][number];
}): JSX.Element | null {
    switch (media.type) {
        case "album":
            return <AlbumRow album={media} />;
        case "playlist":
            return <PlaylistRow playlist={media} />;
        case "song":
            return <SongRow song={media} />;
        case "video":
            return <VideoRow video={media} />;
        case "station":
            return <StationRow station={media} />;
        default:
            return null;
    }
}

export function LibraryFolders({
    control,
    library,
    filter,
}: {
    control: LibraryOrganizationControl;
    library: TFilteredLibrary;
    filter: EContentType;
}): JSX.Element | null {
    const { state, save, saving } = control;
    const v = useVocabulary();
    const [opened, setOpened] = useState<string | null>(null);
    const [editing, setEditing] = useState<"new" | "rename">();
    const [name, setName] = useState("");
    if (!state) return null;
    const active = state.folders.find((folder) => folder.id === opened);
    const folderId = active?.id ?? null;
    const folderPath = (id: string): string => {
        const labels: string[] = [];
        let folder = state.folders.find((item) => item.id === id);
        while (folder) {
            labels.unshift(folder.name);
            const parent = folder.parentId;
            folder = state.folders.find((item) => item.id === parent);
        }
        return labels.join(" / ");
    };
    const byType = {
        [EContentType.Albums]: library.albums,
        [EContentType.Playlists]: library.playlists,
        [EContentType.Songs]: library.songs,
        [EContentType.Videos]: library.videos,
        [EContentType.Stations]: library.stations,
    };
    const all = [
        ...library.albums,
        ...library.playlists,
        ...library.songs,
        ...library.videos,
        ...library.stations,
    ];
    const visible =
        filter === EContentType.All
            ? all
            : (byType[filter as keyof typeof byType] ?? []);
    const items = visible.filter(
        (item) => (state.locations[item.publicId] ?? null) === folderId
    );
    const move = (id: string, destination: string | null): void => {
        if (!all.some((item) => item.publicId === id)) return;
        const locations = { ...state.locations };
        if (destination) locations[id] = destination;
        else delete locations[id];
        void save({ locations });
    };
    const dropProps = (
        id: string | null
    ): Pick<HTMLAttributes<HTMLButtonElement>, "onDragOver" | "onDrop"> => ({
        onDragOver: (event: DragEvent<HTMLButtonElement>): void => {
            if (event.dataTransfer.types.includes(dragType))
                event.preventDefault();
        },
        onDrop: (event: DragEvent<HTMLButtonElement>): void => {
            const item = event.dataTransfer.getData(dragType);
            if (!item) return;
            event.preventDefault();
            event.stopPropagation();
            move(item, id);
        },
    });
    return (
        <section className="space-y-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <button
                        {...dropProps(null)}
                        className="hover:text-primary"
                        onClick={() => setOpened(null)}
                    >
                        {v.LIBRARY}
                    </button>
                    {active && (
                        <>
                            <span aria-hidden>/</span>
                            <button
                                onClick={() => setOpened(active.parentId)}
                                {...dropProps(active.parentId)}
                                className="text-muted-foreground hover:text-primary"
                                aria-label={v.LIBRARY_PARENT_FOLDER}
                            >
                                ↑
                            </button>
                            <h2 className="font-semibold">
                                {folderPath(active.id)}
                            </h2>
                        </>
                    )}
                </div>
                <div className="flex gap-3">
                    {active && (
                        <button
                            className="text-sm"
                            disabled={saving}
                            onClick={() => {
                                setName(active.name);
                                setEditing("rename");
                            }}
                        >
                            {v.LIBRARY_RENAME_FOLDER}
                        </button>
                    )}
                    {active &&
                        !state.folders.some(
                            (folder) => folder.parentId === active.id
                        ) &&
                        !Object.values(state.locations).includes(active.id) && (
                            <button
                                className="text-muted-foreground text-sm"
                                disabled={saving}
                                onClick={() => {
                                    void save({
                                        folders: state.folders.filter(
                                            (folder) => folder.id !== active.id
                                        ),
                                    });
                                    setOpened(active.parentId);
                                }}
                            >
                                {v.LIBRARY_DELETE_EMPTY_FOLDER}
                            </button>
                        )}
                    <button
                        className="bg-muted flex items-center gap-2 rounded-lg px-3 py-2 text-sm"
                        disabled={saving}
                        onClick={() => {
                            setName("");
                            setEditing("new");
                        }}
                    >
                        <FolderPlus size={18} /> {v.LIBRARY_NEW_FOLDER}
                    </button>
                </div>
            </div>
            {editing && (
                <form
                    className="flex items-center gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const label = name.trim();
                        if (!label) return;
                        const folders =
                            editing === "rename" && active
                                ? state.folders.map((folder) =>
                                      folder.id === active.id
                                          ? { ...folder, name: label }
                                          : folder
                                  )
                                : [
                                      ...state.folders,
                                      {
                                          id: crypto.randomUUID(),
                                          name: label,
                                          parentId: folderId,
                                      },
                                  ];
                        void save({ folders });
                        setName("");
                        setEditing(undefined);
                    }}
                >
                    <input
                        className="bg-muted w-52 rounded-lg px-3 py-2 text-sm"
                        maxLength={80}
                        aria-label={v.LIBRARY_FOLDER_NAME}
                        placeholder={v.LIBRARY_FOLDER_NAME}
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                    />
                    <button
                        className="text-primary rounded-lg px-2 py-2 text-sm"
                        type="submit"
                        disabled={!name.trim() || saving}
                    >
                        {editing === "rename"
                            ? v.SAVE
                            : v.LIBRARY_CREATE_FOLDER}
                    </button>
                    <button type="button" onClick={() => setEditing(undefined)}>
                        {v.CANCEL}
                    </button>
                </form>
            )}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
                {state.folders
                    .filter((folder) => folder.parentId === folderId)
                    .map((folder) => (
                        <button
                            key={folder.id}
                            {...dropProps(folder.id)}
                            onClick={() => setOpened(folder.id)}
                            className="bg-muted hover:bg-accent flex min-w-0 items-center gap-3 rounded-xl px-4 py-4 text-left"
                        >
                            <Folder
                                className="text-primary shrink-0"
                                size={22}
                            />
                            <span className="truncate text-sm font-medium">
                                {folder.name}
                            </span>
                        </button>
                    ))}
            </div>
            <ul className="space-y-1">
                {items.map((item) => (
                    <li
                        key={item.publicId}
                        draggable={!saving}
                        onDragStart={(event) => {
                            event.dataTransfer.setData(dragType, item.publicId);
                            event.dataTransfer.effectAllowed = "move";
                        }}
                        className="flex items-center gap-2"
                    >
                        <div className="min-w-0 flex-1">
                            <MediaRow media={item} />
                        </div>
                        <label className="text-muted-foreground flex items-center gap-1">
                            <FolderInput aria-hidden size={16} />
                            <select
                                className="bg-muted max-w-32 rounded-md px-2 py-1 text-xs"
                                aria-label={`${v.LIBRARY_MOVE_TO_FOLDER} · ${item.name}`}
                                disabled={saving}
                                value={state.locations[item.publicId] ?? ""}
                                onChange={(event) =>
                                    move(
                                        item.publicId,
                                        event.target.value || null
                                    )
                                }
                            >
                                <option value="">{v.LIBRARY}</option>
                                {state.folders.map((folder) => (
                                    <option key={folder.id} value={folder.id}>
                                        {folderPath(folder.id)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </li>
                ))}
            </ul>
        </section>
    );
}
