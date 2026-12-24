import type { SpotifyChartResponse } from "@/dto";
import { getRockIt } from "@/rockit/rockitRef";
import type { CollectionPageState } from "@/models/interfaces/collectionPageState";
import { chartKeyForCollection } from "@/lib/spotifyCharts";
import { createAtom } from "@/lib/store";

/** Append bounded pages while discarding stale responses after search or refresh. */
export class CollectionPager {
    readonly state;
    readonly chartKey;
    private snapshot?: SpotifyChartResponse;
    async playExternal(track: SpotifyChartResponse["tracks"][number]) {
        if (this.snapshot)
            await getRockIt().queueManager.playSpotifyChartAsync(
                this.snapshot,
                track
            );
    }

    private generation = 0;
    private requestedOffset = 0;
    private requestedAppend = false;
    private searchTimer?: ReturnType<typeof setTimeout>;

    constructor(
        readonly publicId: string,
        initial?: Partial<CollectionPageState>
    ) {
        this.chartKey = chartKeyForCollection(publicId);
        this.state = createAtom<CollectionPageState>({
            media: [],
            expandedByMediaId: {},
            query: "",
            offset: 0,
            limit: 100,
            total: 0,
            hasMore: false,
            loading: false,
            ...initial,
            ...(this.chartKey ? { loading: true, tracks: [] } : {}),
        });
    }

    dispose(): void {
        this.generation++;
        clearTimeout(this.searchTimer);
    }

    search(query: string): void {
        this.generation++;
        clearTimeout(this.searchTimer);
        this.state.set({
            ...this.state.get(),
            query,
            media: [],
            tracks: this.chartKey ? [] : undefined,
            expandedByMediaId: {},
            offset: 0,
            total: 0,
            hasMore: false,
            loading: true,
            error: undefined,
        });
        this.searchTimer = setTimeout(() => {
            void this.load(0, query);
        }, 250);
    }

    async load(
        offset = 0,
        query = this.state.get().query,
        append = false
    ): Promise<void> {
        this.requestedOffset = offset;
        this.requestedAppend = append;
        const generation = ++this.generation;
        const previous = this.state.get();
        this.state.set({ ...previous, loading: true, query, error: undefined });
        if (this.chartKey) {
            const { queueManager, vocabularyManager } = getRockIt();
            if (!this.snapshot) {
                const response = await queueManager
                    .loadSpotifyChart(this.chartKey, Boolean(previous.error))
                    .catch(() => undefined);
                if (generation !== this.generation) return;
                if (!response?.isOk() || !response.result.tracks.length) {
                    this.state.set({
                        ...previous,
                        loading: false,
                        error: vocabularyManager.vocabulary
                            .HOME_CHART_UNAVAILABLE,
                    });
                    return;
                }
                this.snapshot = response.result;
            }
            const term = query.trim().toLowerCase();
            const tracks = this.snapshot.tracks.filter(
                (track) =>
                    !term ||
                    [
                        track.name,
                        ...track.artists.map((artist) => artist.name),
                    ].some((value) => value.toLowerCase().includes(term))
            );
            const ids = new Set(tracks.map((track) => track.publicId));
            const media = this.snapshot.songs.filter((song) =>
                ids.has(song.publicId)
            );
            this.state.set({
                ...previous,
                media,
                tracks,
                total: tracks.length,
                loading: false,
                error: undefined,
            });
            return;
        }
        const response = await getRockIt().http.getCollectionItems(
            this.publicId,
            offset,
            previous.limit,
            query
        );
        if (generation !== this.generation) return;
        if (response.isNotOk()) {
            this.state.set({
                ...previous,
                query,
                loading: false,
                error: response.message,
            });
            return;
        }
        if (!response.isOk()) return;
        const page = response.result;
        const expandedByMediaId: Record<string, boolean> = append
            ? { ...previous.expandedByMediaId }
            : {};
        for (const entry of page.items)
            expandedByMediaId[entry.item.publicId] = entry.expanded;
        this.state.set({
            collection: page.collection,
            media: [
                ...(append ? previous.media : []),
                ...page.items.map((entry) => entry.item),
            ],
            expandedByMediaId,
            query,
            offset: append ? previous.offset : page.offset,
            limit: page.limit,
            total: page.total,
            hasMore: page.hasMore,
            loading: false,
        });
    }

    async next(): Promise<void> {
        const state = this.state.get();
        if (!state.loading && state.hasMore)
            await this.load(
                state.offset + state.media.length,
                state.query,
                true
            );
    }
    async retry(): Promise<void> {
        await this.load(
            this.requestedOffset,
            this.state.get().query,
            this.requestedAppend
        );
    }
}
