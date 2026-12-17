import type { SyncCollectionRow } from "@/dto";
import type { TMedia } from "@/models/types/media";
import type { SyncPlayable } from "@/models/types/syncCatalog";

/** Lowercase and without accents, so "beyonce" finds "Beyoncé". */
export function normalizeSyncSearch(text: string): string {
    return text
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase()
        .trim();
}

/** The words of a query; a row matches when its text contains every word. */
export function syncSearchTerms(query: string): string[] {
    return normalizeSyncSearch(query).split(/\s+/).filter(Boolean);
}

function matches(fields: Array<string | undefined>, terms: string[]): boolean {
    if (terms.length === 0) return true;
    const text = normalizeSyncSearch(fields.filter(Boolean).join(" "));
    return terms.every((term) => text.includes(term));
}

/** Search an album or playlist by its name and its artists or owner. */
export function collectionMatchesSearch(
    row: SyncCollectionRow,
    terms: string[]
): boolean {
    const summary = row.summary;
    return matches(
        summary.type === "album"
            ? [summary.name, ...summary.artists.map((a) => a.name)]
            : [summary.name, summary.owner.name],
        terms
    );
}

/** Search a song, video or station (see ``selectPlayable``) by its name, artists and album. */
export function mediaMatchesSearch(
    media: SyncPlayable,
    terms: string[]
): boolean {
    return matches(
        [
            media.name,
            ...("artists" in media ? media.artists.map((a) => a.name) : []),
            "album" in media ? media.album.name : undefined,
        ],
        terms
    );
}

/** Search a listed entry of any kind by its name and the names around it. */
export function listedMediaMatchesSearch(
    media: TMedia,
    terms: string[]
): boolean {
    return matches(
        [
            media.name,
            ...("artists" in media ? media.artists.map((a) => a.name) : []),
            "album" in media && typeof media.album === "object"
                ? media.album.name
                : undefined,
            "owner" in media && typeof media.owner === "object"
                ? media.owner.name
                : undefined,
        ],
        terms
    );
}
