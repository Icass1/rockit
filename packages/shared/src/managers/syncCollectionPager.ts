import { CollectionPager } from "@/managers/collectionPager";
import type { ReadableAtom } from "nanostores";
import type { SyncCollectionView } from "@/models/interfaces/syncCollection";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import { selectCollection } from "@/lib/sync/domain/selectors/collectionSelectors";
import {
    listedMediaMatchesSearch,
    syncSearchTerms,
} from "@/lib/sync/domain/selectors/librarySearch";

/** What the pager needs of the sync client. */
export interface SyncCollectionSource {
    query<T>(read: (reader: SyncReader) => T): ReadableAtom<T>;
}

/**
 * A ``CollectionPager`` that lists an album or playlist from the device's
 * synced copy instead of the network. The whole collection is local, so it
 * is one page; searching filters it at once. Its state is derived from the
 * synced rows and follows them while started.
 */
export class SyncCollectionPager extends CollectionPager {
    private readonly view: ReadableAtom<SyncCollectionView | null>;
    private stopListening?: () => void;

    constructor(
        publicId: string,
        private readonly source: SyncCollectionSource
    ) {
        super(publicId);
        this.view = source.query((reader) =>
            selectCollection(reader, publicId)
        );
        this.publish();
    }

    /** Follow the synced rows. ``dispose`` stops; starting again resumes. */
    start(): void {
        if (this.stopListening) return;
        this.stopListening = this.view.listen(() => this.publish());
        this.publish();
    }

    override createChild(publicId: string): CollectionPager {
        return new SyncCollectionPager(publicId, this.source);
    }

    override dispose(): void {
        super.dispose();
        this.stopListening?.();
        this.stopListening = undefined;
    }

    override search(query: string): void {
        this.state.set({ ...this.state.get(), query });
        this.publish();
    }

    /** Nested lists are loaded through here; it starts following their rows. */
    override async load(): Promise<void> {
        this.start();
    }

    override async next(): Promise<void> {}

    override async retry(): Promise<void> {
        this.publish();
    }

    private publish(): void {
        const view = this.view.get();
        const state = this.state.get();
        const terms = syncSearchTerms(state.query);
        const all = view?.media ?? [];
        const media = terms.length
            ? all.filter((item) => listedMediaMatchesSearch(item, terms))
            : all;
        if (media === state.media && state.loading === (view === null)) return;
        this.state.set({
            ...state,
            media,
            expandedByMediaId: {},
            offset: 0,
            total: media.length,
            hasMore: false,
            // Not on this device yet: the sync client is fetching it.
            loading: view === null,
            error: undefined,
        });
    }
}
