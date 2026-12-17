import type { BaseSongWithAlbumResponse, SongListResponse } from "@/dto";
import type { AutoplayRecommendation } from "@/models/types/autoplayRecommendation";
import type { HomeMixPeriod } from "@/models/types/homeMixPeriod";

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
