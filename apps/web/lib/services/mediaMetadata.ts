import type { Metadata } from "next";
import type { MediaResponse } from "@rockit/shared";

type TSharedMedia = MediaResponse["media"];

const SITE_NAME = "RockIt!";
const DESCRIPTION_SEPARATOR = " · ";

function joinNames(items: { name: string }[]): string {
    return items
        .map((item) => item.name)
        .filter(Boolean)
        .join(", ");
}

/** Link-preview subtitle built only from media data, never from UI copy. */
export function describeSharedMedia(media: TSharedMedia): string {
    const parts: (string | null | undefined)[] = [];
    switch (media.type) {
        case "song":
            parts.push(joinNames(media.artists), media.album.name);
            break;
        case "video":
        case "album":
            parts.push(joinNames(media.artists));
            break;
        case "playlist":
            parts.push(media.owner.name, media.description);
            break;
        case "artist":
            parts.push(media.genre);
            break;
        case "station":
            parts.push(media.country, media.tags);
            break;
    }
    return parts
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(DESCRIPTION_SEPARATOR);
}

function openGraphType(
    media: TSharedMedia
):
    | "music.song"
    | "music.album"
    | "music.playlist"
    | "video.other"
    | "profile"
    | "website" {
    switch (media.type) {
        case "song":
            return "music.song";
        case "album":
            return "music.album";
        case "playlist":
            return "music.playlist";
        case "video":
            return "video.other";
        case "artist":
            return "profile";
        case "station":
            return "website";
    }
}

/** Open Graph and Twitter tags so chat apps preview the shared media. */
export function buildSharedMediaMetadata(
    media: TSharedMedia,
    url: string
): Metadata {
    const title = media.name;
    const description = describeSharedMedia(media) || undefined;
    const images = media.imageUrl
        ? [{ url: media.imageUrl, alt: media.name }]
        : undefined;
    return {
        title,
        description,
        openGraph: {
            type: openGraphType(media),
            url,
            siteName: SITE_NAME,
            title,
            description,
            images,
        },
        twitter: {
            card: "summary",
            title,
            description,
            images: images?.map((image) => image.url),
        },
    };
}
