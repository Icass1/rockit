import type {
    SyncChangeSet,
    SyncMutation,
    SyncPendingMutation,
    SyncReader,
    SyncTable,
    SyncWriteTransaction,
} from "@/models/interfaces/syncEngine";
import type { SyncIndexValues } from "@/models/types/syncEngine";
import { structuralShare } from "@/lib/sync/engine/structuralShare";
import { syncIndexName } from "@/lib/sync/engine/syncDefinitions";

const DELETED = Symbol("deleted");
type OverlayValue = unknown | typeof DELETED;
type Listener = (changes: SyncChangeSet) => void;

interface IndexDefinition {
    name: string;
    values: (row: unknown) => SyncIndexValues;
}

function addTo(
    map: Map<string, Set<string>>,
    group: string,
    item: string
): void {
    let items = map.get(group);
    if (!items) map.set(group, (items = new Set()));
    items.add(item);
}

function valuesOf(index: IndexDefinition, row: unknown): readonly string[] {
    if (row === undefined) return [];
    const values = index.values(row);
    if (values === null || values === undefined) return [];
    return typeof values === "string" ? [values] : values;
}

/** Collects the visible rows, and index values, one batch changes. */
class ChangeCollector {
    readonly rows = new Map<string, Set<string>>();
    readonly indexes = new Map<string, Set<string>>();

    add(table: string, key: string): void {
        addTo(this.rows, table, key);
    }

    addIndex(index: string, value: string): void {
        addTo(this.indexes, index, value);
    }

    get empty(): boolean {
        return this.rows.size === 0;
    }
}

/** What one run of a query read: the rows it asked for and the tables it listed. */
export class SyncReadSet {
    readonly rows = new Map<string, Set<string>>();
    readonly tables = new Set<string>();
    readonly indexes = new Map<string, Set<string>>();

    addRow(table: string, key: string): void {
        addTo(this.rows, table, key);
    }

    addIndex(index: string, value: string): void {
        addTo(this.indexes, index, value);
    }

    /** Whether a batch changed anything this read depends on. */
    touchedBy(changes: SyncChangeSet): boolean {
        if (changes.full) return true;
        for (const [table, changed] of changes.rows) {
            if (this.tables.has(table)) return true;
            if (intersects(this.rows.get(table), changed)) return true;
        }
        for (const [index, changed] of changes.indexes) {
            if (intersects(this.indexes.get(index), changed)) return true;
        }
        return false;
    }
}

function intersects(
    a: ReadonlySet<string> | undefined,
    b: ReadonlySet<string>
): boolean {
    if (!a) return false;
    const [small, large] = a.size < b.size ? [a, b] : [b, a];
    for (const item of small) if (large.has(item)) return true;
    return false;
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
    private readonly indexDefinitions = new Map<string, IndexDefinition[]>();
    /** Index name to value to the keys filed under it. */
    private readonly indexes = new Map<string, Map<string, Set<string>>>();
    private readonly indexCache = new Map<string, Map<string, string[]>>();

    constructor(
        private readonly mutations: ReadonlyMap<string, SyncMutation>,
        tables: readonly SyncTable[] = []
    ) {
        for (const table of tables) {
            const definitions = Object.entries(table.indexes ?? {}).map(
                ([name, values]) => ({
                    name: syncIndexName(table.name, name),
                    values,
                })
            );
            if (definitions.length === 0) continue;
            this.indexDefinitions.set(table.name, definitions);
            for (const definition of definitions)
                this.indexes.set(definition.name, new Map());
        }
    }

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
            index: (index, value) => {
                reads.addIndex(index, value);
                return this.index(index, value);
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

    index(index: string, value: string): readonly string[] {
        const values = this.indexes.get(index);
        if (!values) throw new Error(`Unknown sync index ${index}`);
        let cache = this.indexCache.get(index);
        if (!cache) this.indexCache.set(index, (cache = new Map()));
        let keys = cache.get(value);
        if (!keys) cache.set(value, (keys = [...(values.get(value) ?? [])]));
        return keys;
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
        this.rebuildIndexes();
        this.emit({ full: true, rows: new Map(), indexes: new Map() });
    }

    /** Apply server rows; a null value deletes. Returns the visible changes. */
    applyConfirmed(
        ops: Iterable<{ table: string; key: string; value: unknown }>
    ): SyncChangeSet {
        const changes = new ChangeCollector();
        for (const op of ops) {
            const before = this.get(op.table, op.key);
            if (op.value === null) this.confirmed.get(op.table)?.delete(op.key);
            else {
                // A row equal to the one held keeps its identity, so nothing re-renders.
                const table = this.table(op.table);
                table.set(op.key, structuralShare(table.get(op.key), op.value));
            }
            this.noteChange(
                changes,
                op.table,
                op.key,
                before,
                this.get(op.table, op.key)
            );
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
                let after = visible(this.confirmed, next, table, key);
                const replayed = next.get(table)?.get(key);
                if (replayed !== undefined && replayed !== DELETED) {
                    // Replays build new objects; keep the old one when equal.
                    after = structuralShare(before, replayed);
                    next.get(table)!.set(key, after);
                }
                this.noteChange(changes, table, key, before, after);
            }
        }
        this.overlay = next;
        return this.publish(changes);
    }

    /** Record a row's visible change and move it between index values. */
    private noteChange(
        changes: ChangeCollector,
        table: string,
        key: string,
        before: unknown,
        after: unknown
    ): void {
        if (before === after) return;
        changes.add(table, key);
        for (const definition of this.indexDefinitions.get(table) ?? []) {
            const old = valuesOf(definition, before);
            const next = valuesOf(definition, after);
            const filed = this.indexes.get(definition.name)!;
            for (const value of old) {
                if (next.includes(value)) continue;
                const keys = filed.get(value);
                keys?.delete(key);
                if (keys?.size === 0) filed.delete(value);
                changes.addIndex(definition.name, value);
            }
            for (const value of next) {
                if (old.includes(value)) continue;
                addTo(filed, value, key);
                changes.addIndex(definition.name, value);
            }
        }
    }

    /** File every visible row again, after a full replacement. */
    private rebuildIndexes(): void {
        this.indexCache.clear();
        for (const [table, definitions] of this.indexDefinitions) {
            for (const definition of definitions) {
                const filed = new Map<string, Set<string>>();
                const rows = new Map(this.confirmed.get(table));
                for (const [key, value] of this.overlay.get(table) ?? []) {
                    if (value === DELETED) rows.delete(key);
                    else rows.set(key, value);
                }
                for (const [key, row] of rows) {
                    for (const value of valuesOf(definition, row))
                        addTo(filed, value, key);
                }
                this.indexes.set(definition.name, filed);
            }
        }
    }

    private table(name: string): Map<string, unknown> {
        let table = this.confirmed.get(name);
        if (!table) this.confirmed.set(name, (table = new Map()));
        return table;
    }

    private publish(collector: ChangeCollector): SyncChangeSet {
        const changes: SyncChangeSet = {
            full: false,
            rows: collector.rows,
            indexes: collector.indexes,
        };
        if (collector.empty) return changes;
        for (const table of collector.rows.keys()) this.listCache.delete(table);
        for (const [index, values] of collector.indexes) {
            const cache = this.indexCache.get(index);
            for (const value of values) cache?.delete(value);
        }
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
