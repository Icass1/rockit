import type {
    MediaTypeName,
    SyncBookmarkAddArgs,
    SyncBookmarkRemoveArgs,
    SyncBookmarkUpdateArgs,
    SyncLibraryMediaArgs,
    SyncLikeMediaArgs,
    SyncPlaylistAddContributorArgs,
    SyncPlaylistCreateArgs,
    SyncPlaylistDeleteArgs,
    SyncPlaylistMediaArgs,
    SyncPlaylistRemoveContributorArgs,
    SyncPlaylistRenameArgs,
    SyncPlaylistReorderArgs,
    SyncPlaylistSetDisabledArgs,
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

/**
 * ``type``, when the UI knows it, lets the entry show before the device holds
 * the media; the server ignores it.
 */
export type SyncPlaylistAddMediaMutationArgs = SyncPlaylistMediaArgs & {
    at: string;
    type?: MediaTypeName;
};

export type SyncPlaylistRemoveMediaMutationArgs = SyncPlaylistMediaArgs;

export type SyncPlaylistRenameMutationArgs = SyncPlaylistRenameArgs;

export type SyncPlaylistDeleteMutationArgs = SyncPlaylistDeleteArgs;

export type SyncPlaylistReorderMutationArgs = SyncPlaylistReorderArgs;

export type SyncPlaylistSetDisabledMutationArgs = SyncPlaylistSetDisabledArgs;

/**
 * ``username`` labels the contributor until the server's row arrives; the
 * server ignores it and reads the name from the user.
 */
export type SyncPlaylistAddContributorMutationArgs =
    SyncPlaylistAddContributorArgs & { username: string };

export type SyncPlaylistRemoveContributorMutationArgs =
    SyncPlaylistRemoveContributorArgs;

/**
 * ``type`` is the media type the UI already knows, so the library row can be
 * shown before the device holds the media itself; the server checks the real
 * type and ignores it.
 */
export type SyncLibraryAddMutationArgs = SyncLibraryMediaArgs & {
    at: string;
    /** Client only: the type when the device does not hold the media yet. */
    type?: MediaTypeName;
};

export type SyncLibraryRemoveMutationArgs = SyncLibraryMediaArgs;

/** ``at`` dates the optimistic like rows; the server records its own time. */
export type SyncLikeAddMutationArgs = SyncLikeMediaArgs & { at: string };

export type SyncLikeRemoveMutationArgs = SyncLikeMediaArgs;

/** ``at`` dates the optimistic bookmark row; the server records its own time. */
export type SyncBookmarkAddMutationArgs = SyncBookmarkAddArgs & { at: string };

export type SyncBookmarkUpdateMutationArgs = SyncBookmarkUpdateArgs;

export type SyncBookmarkRemoveMutationArgs = SyncBookmarkRemoveArgs;
