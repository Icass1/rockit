import type {
    SyncChangeSet,
    SyncMutation,
    SyncPendingMutation,
    SyncReader,
    SyncWriteTransaction,
} from "@/lib/sync/syncTypes";

const DELETED = Symbol("deleted");
type OverlayValue = unknown | typeof DELETED;
type Listener = (changes: SyncChangeSet) => void;

/** Collects the visible rows one batch changes. */
class ChangeCollector {
    readonly rows = new Map<string, Set<string>>();

    add(table: string, key: string): void {
        let keys = this.rows.get(table);
        if (!keys) this.rows.set(table, (keys = new Set()));
        keys.add(key);
    }

    get empty(): boolean {
        return this.rows.size === 0;
    }
}

/** What one run of a query read: the rows it asked for and the tables it listed. */
export class SyncReadSet {
    readonly rows = new Map<string, Set<string>>();
    readonly tables = new Set<string>();

    addRow(table: string, key: string): void {
        let keys = this.rows.get(table);
        if (!keys) this.rows.set(table, (keys = new Set()));
        keys.add(key);
    }

    /** Whether a batch changed anything this read depends on. */
    touchedBy(changes: SyncChangeSet): boolean {
        if (changes.full) return true;
        for (const [table, changed] of changes.rows) {
            if (this.tables.has(table)) return true;
            const read = this.rows.get(table);
            if (!read) continue;
            const [small, large] =
                read.size < changed.size ? [read, changed] : [changed, read];
            for (const key of small) if (large.has(key)) return true;
        }
        return false;
    }
}

/**
 * Rows the server confirmed, plus an overlay of pending mutations replayed on top.
 *
 * Reads return the overlay first. Whenever confirmed data or the pending list
 * changes, the overlay is rebuilt by replaying every pending mutation, so a
 * rejected or confirmed mutation simply disappears from it.
 *
 * Every applied batch publishes the ``(table, key)`` pairs whose visible value
 * changed, so readers re-run only for the rows they read.
 */
export class SyncStore implements SyncReader {
    private readonly confirmed = new Map<string, Map<string, unknown>>();
    private overlay = new Map<string, Map<string, OverlayValue>>();
    private readonly listeners = new Set<Listener>();
    private readonly listCache = new Map<string, unknown[]>();

    constructor(
        private readonly mutations: ReadonlyMap<string, SyncMutation>
    ) {}

    /** Called after every batch that changes visible rows. */
    subscribe(listener: Listener): () => void {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    }

    /** Run ``read`` and record every row and table it reads. */
    track<T>(read: (reader: SyncReader) => T): {
        value: T;
        reads: SyncReadSet;
    } {
        const reads = new SyncReadSet();
        const reader: SyncReader = {
            get: <R>(table: string, key: string) => {
                reads.addRow(table, key);
                return this.get<R>(table, key);
            },
            has: (table, key) => {
                reads.addRow(table, key);
                return this.has(table, key);
            },
            list: <R>(table: string) => {
                reads.tables.add(table);
                return this.list<R>(table);
            },
        };
        return { value: read(reader), reads };
    }

    get<T>(table: string, key: string): T | undefined {
        const overlaid = this.overlay.get(table)?.get(key);
        if (overlaid === DELETED) return undefined;
        if (overlaid !== undefined) return overlaid as T;
        return this.confirmed.get(table)?.get(key) as T | undefined;
    }

    has(table: string, key: string): boolean {
        return this.get(table, key) !== undefined;
    }

    /** Every visible row of a table; the array is reused until the table changes. */
    list<T>(table: string): readonly T[] {
        const cached = this.listCache.get(table);
        if (cached) return cached as T[];
        const merged = new Map(this.confirmed.get(table));
        for (const [key, value] of this.overlay.get(table) ?? []) {
            if (value === DELETED) merged.delete(key);
            else merged.set(key, value);
        }
        const rows = [...merged.values()];
        this.listCache.set(table, rows);
        return rows as T[];
    }

    confirmedRows(): Array<[string, string, unknown]> {
        const rows: Array<[string, string, unknown]> = [];
        for (const [table, values] of this.confirmed) {
            for (const [key, value] of values) rows.push([table, key, value]);
        }
        return rows;
    }

    /** Replace all confirmed rows, e.g. after a bootstrap. */
    replaceConfirmed(rows: Iterable<[string, string, unknown]>): void {
        this.confirmed.clear();
        for (const [table, key, value] of rows)
            this.table(table).set(key, value);
        this.listCache.clear();
        this.emit({ full: true, rows: new Map() });
    }

    /** Apply server rows; a null value deletes. Returns the visible changes. */
    applyConfirmed(
        ops: Iterable<{ table: string; key: string; value: unknown }>
    ): SyncChangeSet {
        const changes = new ChangeCollector();
        for (const op of ops) {
            const before = this.get(op.table, op.key);
            if (op.value === null) this.confirmed.get(op.table)?.delete(op.key);
            else this.table(op.table).set(op.key, op.value);
            if (this.get(op.table, op.key) !== before)
                changes.add(op.table, op.key);
        }
        return this.publish(changes);
    }

    /** Rebuild the overlay from the pending mutations, in order. */
    replay(pending: readonly SyncPendingMutation[]): SyncChangeSet {
        const previous = this.overlay;
        const next = new Map<string, Map<string, OverlayValue>>();
        const tx: SyncWriteTransaction = {
            get: <T>(table: string, key: string): T | undefined => {
                const value = next.get(table)?.get(key);
                if (value === DELETED) return undefined;
                if (value !== undefined) return value as T;
                return this.confirmed.get(table)?.get(key) as T | undefined;
            },
            put: (table, key, value) => {
                let rows = next.get(table);
                if (!rows) next.set(table, (rows = new Map()));
                rows.set(key, value);
            },
            delete: (table, key) => {
                let rows = next.get(table);
                if (!rows) next.set(table, (rows = new Map()));
                rows.set(key, DELETED);
            },
        };
        for (const mutation of pending) {
            this.mutations.get(mutation.name)?.apply(tx, mutation.args);
        }
        const changes = new ChangeCollector();
        for (const table of new Set([...previous.keys(), ...next.keys()])) {
            const keys = new Set([
                ...(previous.get(table)?.keys() ?? []),
                ...(next.get(table)?.keys() ?? []),
            ]);
            for (const key of keys) {
                const before = visible(this.confirmed, previous, table, key);
                const after = visible(this.confirmed, next, table, key);
                if (before !== after) changes.add(table, key);
            }
        }
        this.overlay = next;
        return this.publish(changes);
    }

    private table(name: string): Map<string, unknown> {
        let table = this.confirmed.get(name);
        if (!table) this.confirmed.set(name, (table = new Map()));
        return table;
    }

    private publish(collector: ChangeCollector): SyncChangeSet {
        const changes: SyncChangeSet = { full: false, rows: collector.rows };
        if (collector.empty) return changes;
        for (const table of collector.rows.keys()) this.listCache.delete(table);
        this.emit(changes);
        return changes;
    }

    private emit(changes: SyncChangeSet): void {
        for (const listener of [...this.listeners]) listener(changes);
    }
}

function visible(
    confirmed: Map<string, Map<string, unknown>>,
    overlay: Map<string, Map<string, OverlayValue>>,
    table: string,
    key: string
): unknown {
    const overlaid = overlay.get(table)?.get(key);
    if (overlaid === DELETED) return undefined;
    if (overlaid !== undefined) return overlaid;
    return confirmed.get(table)?.get(key);
}
