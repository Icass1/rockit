import type { PointerEvent } from "react";
import type { TMedia } from "@rockit/shared";
import type { LibraryMovableItem } from "@/models/interfaces/libraryFolders";

/** Media that can be copied to an owned playlist. */
export type LibraryDragMedia = Extract<TMedia, { type: "song" | "album" }>;

export interface LibraryDragItem extends LibraryMovableItem {
    imageUrl?: string;
    /** Set when the item can also be dropped on a playlist. */
    playlistMedia?: LibraryDragMedia;
}

export interface LibraryDropTarget {
    kind: "playlist" | "folder";
    /** The playlist or folder id, or the key of the top level of the library. */
    key: string;
}

export interface LibraryDragDropState {
    enabled: boolean;
    source: LibraryDragItem | null;
    targetId: string | null;
    ownedIds: ReadonlySet<string>;
    pendingIds: ReadonlySet<string>;
    successIds: ReadonlySet<string>;
    start: (item: LibraryDragItem, event: PointerEvent<HTMLDivElement>) => void;
    suppressClick: () => boolean;
}
