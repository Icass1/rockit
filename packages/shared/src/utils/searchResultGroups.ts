import type { BaseSearchResultsItem } from "@/dto";
import type { SearchResultGroup } from "@/models/interfaces/searchResultGroup";
import { getSearchAlbumPath } from "@/models/types/media";

function normalize(value: string): string {
    return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

function credits(item: BaseSearchResultsItem): string {
    const artists = [
        ...new Set(
            item.artists.map((artist) => normalize(artist.name)).filter(Boolean)
        ),
    ].sort();
    return artists.length ? JSON.stringify(artists) : "";
}

export function groupSearchResults(
    items: readonly BaseSearchResultsItem[]
): SearchResultGroup[] {
    const unique = new Map<string, BaseSearchResultsItem>();
    for (const item of items) {
        const previous = unique.get(item.providerUrl);
        unique.set(
            item.providerUrl,
            previous
                ? {
                      ...previous,
                      lyricsScore: Math.max(
                          previous.lyricsScore ?? 0,
                          item.lyricsScore ?? 0
                      ),
                  }
                : item
        );
    }

    const creditedAlbums = new Map<string, BaseSearchResultsItem[]>();
    for (const item of unique.values()) {
        if (item.type !== "album" || !credits(item)) continue;
        const title = normalize(item.name);
        const matches = creditedAlbums.get(title) ?? [];
        matches.push(item);
        creditedAlbums.set(title, matches);
    }

    const buckets = new Map<string, BaseSearchResultsItem[][]>();
    for (const item of unique.values()) {
        const title = normalize(item.name);
        const exactCredits = credits(item);
        const matches =
            item.type === "album" && !exactCredits
                ? creditedAlbums.get(title)
                : undefined;
        // A provider can omit the artist. Use the other provider's credits only
        // when there is a single credited match for the exact album title.
        const agreedCredits =
            matches &&
            matches.every((source) => source.provider !== item.provider) &&
            new Set(matches.map((source) => source.provider)).size ===
                matches.length &&
            new Set(matches.map(credits)).size === 1
                ? credits(matches[0])
                : "";
        const artists = exactCredits || agreedCredits;
        const canMatch =
            item.type !== "playlist" &&
            item.type !== "radio" &&
            (item.type === "artist" || !!artists);
        const key = canMatch
            ? JSON.stringify([item.type, title, artists])
            : item.providerUrl;
        const editions = buckets.get(key) ?? [];
        const match = editions.find(
            (sources) =>
                !sources.some((source) => source.provider === item.provider)
        );
        if (match) match.push(item);
        else editions.push([item]);
        buckets.set(key, editions);
    }

    return [...buckets].flatMap(([key, editions]) =>
        editions.map((sources, index) => {
            const selected =
                sources.find(
                    (source) => source.downloaded && source.publicId
                ) ??
                sources.find((source) => source.downloaded) ??
                sources.find(getSearchAlbumPath) ??
                sources[0];
            const credited = sources.find((source) => credits(source));
            return {
                key: `${key}:${index}`,
                sources,
                media: {
                    ...selected,
                    artists: credits(selected)
                        ? selected.artists
                        : (credited?.artists ?? selected.artists),
                    lyricsScore: Math.max(
                        ...sources.map((source) => source.lyricsScore ?? 0)
                    ),
                },
            };
        })
    );
}
