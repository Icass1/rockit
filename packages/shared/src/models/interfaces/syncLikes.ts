/** How much of an album or playlist the user likes. */
export interface SyncCollectionLikes {
    /** Public ids of its songs, videos and stations, in order. */
    ids: string[];
    allLiked: boolean;
    anyLiked: boolean;
}
