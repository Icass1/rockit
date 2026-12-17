/** Names of the mutations the backend registers. */
export const SYNC_MUTATIONS = {
    playlistRename: "playlist.rename",
    playlistCreate: "playlist.create",
    playlistAddMedia: "playlist.addMedia",
    playlistRemoveMedia: "playlist.removeMedia",
    playlistDelete: "playlist.delete",
    playlistReorder: "playlist.reorder",
    playlistSetDisabled: "playlist.setDisabled",
    playlistAddContributor: "playlist.addContributor",
    playlistRemoveContributor: "playlist.removeContributor",
    libraryAdd: "library.add",
    libraryRemove: "library.remove",
    likeAdd: "like.add",
    likeRemove: "like.remove",
    bookmarkAdd: "bookmark.add",
    bookmarkUpdate: "bookmark.update",
    bookmarkRemove: "bookmark.remove",
} as const;
