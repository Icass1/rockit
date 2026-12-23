"use client";

import {
    useMemo,
    useState,
    type DragEvent,
    type HTMLAttributes,
    type JSX,
} from "react";
import { LibraryFolderArtwork, libraryFolderColors } from "@rockit/ui";
import { libraryFolderCovers } from "@rockit/ui/headless/libraryFolderCovers";
import type { LibraryOrganizationControl } from "@rockit/ui/headless/useLibraryOrganization";
import { FolderInput, FolderPlus } from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import type { TFilteredLibrary } from "@/models/interfaces/useLibraryData";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    AlbumCard,
    PlaylistCard,
    SongCard,
    StationCard,
    VideoCard,
} from "@/components/Library/LibraryCards";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { CollectionPlay } from "@/components/ui/Playback/Playback";

const dragType = "application/x-rockit-library-item";

function MediaCard({
    media,
}: {
    media: TFilteredLibrary[keyof TFilteredLibrary][number];
}): JSX.Element | null {
    switch (media.type) {
        case "album":
            return <AlbumCard album={media} />;
        case "playlist":
            return <PlaylistCard playlist={media} />;
        case "song":
            return <SongCard song={media} />;
        case "video":
            return <VideoCard video={media} />;
        case "station":
            return <StationCard station={media} />;
        default:
            return null;
    }
}

export function LibraryFolders({
    control,
    library,
    filter,
    catalog,
}: {
    control: LibraryOrganizationControl;
    library: TFilteredLibrary;
    filter: EContentType;
    catalog: TFilteredLibrary;
}): JSX.Element | null {
    const { state, save, saving } = control;
    const v = useVocabulary();
    const [opened, setOpened] = useState<string | null>(null);
    const [editing, setEditing] = useState<"new" | "rename">();
    const [name, setName] = useState("");
    const previews = useMemo(
        () =>
            libraryFolderCovers(
                [
                    ...catalog.albums,
                    ...catalog.playlists,
                    ...catalog.songs,
                    ...catalog.videos,
                    ...catalog.stations,
                ],
                state?.locations ?? {}
            ),
        [catalog, state?.locations]
    );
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
    ): Pick<HTMLAttributes<HTMLElement>, "onDragOver" | "onDrop"> => ({
        onDragOver: (event: DragEvent<HTMLElement>): void => {
            if (event.dataTransfer.types.includes(dragType))
                event.preventDefault();
        },
        onDrop: (event: DragEvent<HTMLElement>): void => {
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
                                          color: null,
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
            {active && (
                <div
                    role="group"
                    aria-label={v.LIBRARY_FOLDER_COLOR}
                    className="flex flex-wrap gap-2"
                >
                    {libraryFolderColors.map((color, index) => (
                        <button
                            key={color}
                            type="button"
                            disabled={saving}
                            aria-label={`${v.LIBRARY_FOLDER_COLOR} ${index + 1}`}
                            aria-pressed={
                                (active.color ?? libraryFolderColors[0]) ===
                                color
                            }
                            style={{ backgroundColor: color }}
                            className="ring-offset-background size-8 rounded-full ring-offset-2 aria-pressed:ring-2"
                            onClick={() =>
                                void save({
                                    folders: state.folders.map((folder) =>
                                        folder.id === active.id
                                            ? { ...folder, color }
                                            : folder
                                    ),
                                })
                            }
                        />
                    ))}
                </div>
            )}
            <ul className="grid grid-cols-2 items-start gap-x-4 gap-y-7 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
                {state.folders
                    .filter((folder) => folder.parentId === folderId)
                    .map((folder) => (
                        <li
                            key={folder.id}
                            className="play-target relative mx-auto w-full max-w-62.5 min-w-0"
                            {...dropProps(folder.id)}
                        >
                            <button
                                onClick={() => setOpened(folder.id)}
                                className="hover:text-primary focus-visible:outline-ring flex w-full flex-col gap-2 rounded-lg text-center focus-visible:outline-2"
                            >
                                <LibraryFolderArtwork
                                    covers={previews.get(folder.id) ?? []}
                                    color={folder.color}
                                />
                                <span className="w-full truncate text-sm font-semibold">
                                    {folder.name}
                                </span>
                            </button>
                            <CollectionPlay
                                id={"folder:" + folder.id}
                                name={folder.name}
                                onPlay={() =>
                                    rockIt.libraryPlaybackManager.toggleFolder(
                                        folder.id,
                                        state
                                    )
                                }
                            />
                        </li>
                    ))}
                {items.map((item) => (
                    <li
                        key={item.publicId}
                        draggable={!saving}
                        onDragStart={(event) => {
                            event.dataTransfer.setData(dragType, item.publicId);
                            event.dataTransfer.effectAllowed = "move";
                        }}
                        className="min-w-0 space-y-2"
                    >
                        <div className="min-w-0">
                            <MediaCard media={item} />
                        </div>
                        <label className="text-muted-foreground flex items-center justify-center gap-1">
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
