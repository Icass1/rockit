import type {
    SyncPlaylistCreateArgs,
    SyncPlaylistMediaArgs,
    SyncPlaylistRenameArgs,
} from "@/dto";

/** The signed-in user, whose identity optimistic rows are built with. */
export interface RockitSyncViewer {
    publicId: string;
    username: string;
}

/**
 * ``at`` is when the user made the change. Optimistic mutations are replayed
 * whenever server data arrives, so they cannot read the clock themselves; the
 * server ignores it and records its own time.
 */
export type SyncPlaylistCreateMutationArgs = SyncPlaylistCreateArgs & {
    at: string;
};

export type SyncPlaylistAddMediaMutationArgs = SyncPlaylistMediaArgs & {
    at: string;
};

export type SyncPlaylistRemoveMediaMutationArgs = SyncPlaylistMediaArgs;

export type SyncPlaylistRenameMutationArgs = SyncPlaylistRenameArgs;
