import type {
    BaseSongWithAlbumResponse,
    HomeMixPeriod,
    SongListResponse,
} from "@/dto";
import type { AutoplayRecommendation } from "@/models/types/autoplayRecommendation";

const MIX_LENGTH = 8;

export function getHomeMixTrack(entry: AutoplayRecommendation) {
    return entry.kind === "song" ? entry.song : entry.item;
}

function trackIdentity(entry: AutoplayRecommendation): string {
    const track = getHomeMixTrack(entry);
    return JSON.stringify(
        [track.artists[0]?.name ?? "", track.name].map((value) =>
            value.trim().normalize("NFKC").toLowerCase()
        )
    );
}

export function placeHomeRecommendations(
    forYou: BaseSongWithAlbumResponse[],
    quick: BaseSongWithAlbumResponse[],
    ...mixes: (SongListResponse | undefined)[]
): { forYou: AutoplayRecommendation[]; quick: AutoplayRecommendation[] } {
    const local = (
        songs: BaseSongWithAlbumResponse[]
    ): AutoplayRecommendation[] =>
        songs.map((song) => ({ kind: "song", song }));
    const localForYou = local(forYou);
    const localQuick = local(quick);
    const seenTracks = new Set(
        [...localForYou, ...localQuick].map(trackIdentity)
    );
    const seenIds = new Set([...forYou, ...quick].map((song) => song.publicId));
    const discoveries: AutoplayRecommendation[] = [];
    for (const mix of mixes) {
        for (const item of mix?.discover ?? []) {
            const entry = { kind: "discover", item } as const;
            const key = trackIdentity(entry);
            if (
                seenTracks.has(key) ||
                (item.publicId && seenIds.has(item.publicId))
            )
                continue;
            seenTracks.add(key);
            if (item.publicId) seenIds.add(item.publicId);
            discoveries.push(entry);
            if (discoveries.length === 4) break;
        }
        if (discoveries.length === 4) break;
    }

    const distribute = (
        songs: AutoplayRecommendation[],
        picks: AutoplayRecommendation[]
    ) => {
        for (const [index, pick] of picks.entries())
            songs.splice(1 + index * 3, 0, pick);
        return songs;
    };
    return {
        forYou: distribute(
            localForYou,
            discoveries.filter((_, index) => index % 2 === 0)
        ),
        quick: distribute(
            localQuick,
            discoveries.filter((_, index) => index % 2 === 1)
        ),
    };
}

export function buildHomeMix(
    period: HomeMixPeriod,
    recommendations: SongListResponse,
    familiar: BaseSongWithAlbumResponse[]
): AutoplayRecommendation[] {
    const familiarLimit = period === "daily" ? 6 : 12;
    const startingPoint = period === "daily" ? 0 : 4;
    const favorites = familiar.slice(0, familiarLimit);
    const local: AutoplayRecommendation[] = [
        ...favorites.slice(startingPoint),
        ...favorites.slice(0, startingPoint),
        ...recommendations.songs,
    ].map((song) => ({ kind: "song", song }));
    const discoveries: AutoplayRecommendation[] = recommendations.discover.map(
        (item) => ({ kind: "discover", item })
    );
    const result: AutoplayRecommendation[] = [];
    const seenTracks = new Set<string>();
    const seenIds = new Set<string>();

    function takeNext(source: AutoplayRecommendation[]): boolean {
        for (
            let candidate = source.shift();
            candidate;
            candidate = source.shift()
        ) {
            const id = getHomeMixTrack(candidate).publicId;
            const key = trackIdentity(candidate);
            if (seenTracks.has(key) || (id && seenIds.has(id))) continue;
            result.push(candidate);
            seenTracks.add(key);
            if (id) seenIds.add(id);
            return true;
        }
        return false;
    }

    while (result.length < MIX_LENGTH) {
        const preferLocal = result.length % 2 === 0;
        if (
            !takeNext(preferLocal ? local : discoveries) &&
            !takeNext(preferLocal ? discoveries : local)
        ) {
            break;
        }
    }
    return result;
}
