import type { BasePlaylistWithoutMediasResponse } from "@/dto";

/** The id the liked songs go by in routes, queues and pins. */
export const LIKED_PLAYLIST_ID = "liked";

const LIKED_IMAGE = "/rockit-background.png";

/**
 * The liked songs as a playlist summary, for list headers. The server builds
 * the same one for ``/featured/liked``; ``name`` comes from the vocabulary.
 */
export function likedPlaylistSummary(
    name: string,
    count: number
): BasePlaylistWithoutMediasResponse {
    return {
        type: "playlist",
        description: null,
        provider: "Core",
        publicId: LIKED_PLAYLIST_ID,
        url: "/playlist/liked",
        providerUrl: "",
        name,
        contributors: [],
        imageUrl: LIKED_IMAGE,
        owner: {
            type: "artist",
            genre: null,
            provider: "Core",
            publicId: "rockit",
            url: "",
            providerUrl: "",
            name: "Rock It!",
            imageUrl: "",
            dominantColor: "",
        },
        playableCount: count,
    };
}
