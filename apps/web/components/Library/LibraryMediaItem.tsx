import type { JSX } from "react";
import type { SharedMediasResponse } from "@/dto";
import type { EMediaContextLocation } from "@rockit/shared";
import {
    AlbumCard,
    ArtistCard,
    PlaylistCard,
    SongCard,
    StationCard,
    VideoCard,
} from "@/components/Library/LibraryCards";
import {
    AlbumRow,
    PlaylistRow,
    SongRow,
    StationRow,
    VideoRow,
} from "@/components/Library/LibraryRows";

/** The card or row of any media. */
export function LibraryMediaItem({
    media,
    variant,
    location,
}: {
    media: SharedMediasResponse["medias"][number];
    variant: "card" | "row";
    location?: EMediaContextLocation;
}): JSX.Element {
    const row = variant === "row";
    switch (media.type) {
        case "album":
            return row ? (
                <AlbumRow album={media} location={location} />
            ) : (
                <AlbumCard album={media} location={location} />
            );
        case "artist":
            return <ArtistCard artist={media} location={location} />;
        case "playlist":
            return row ? (
                <PlaylistRow playlist={media} location={location} />
            ) : (
                <PlaylistCard playlist={media} location={location} />
            );
        case "song": {
            const Song = row ? SongRow : SongCard;
            return (
                <Song
                    song={media}
                    albumName={media.album.name}
                    location={location}
                />
            );
        }
        case "video":
            return row ? (
                <VideoRow video={media} location={location} />
            ) : (
                <VideoCard video={media} location={location} />
            );
        case "station":
            return row ? (
                <StationRow station={media} location={location} />
            ) : (
                <StationCard station={media} location={location} />
            );
    }
}
