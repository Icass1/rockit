import { atom, type ReadableAtom, type WritableAtom } from "nanostores";
import type {
    SyncMutation,
    SyncPendingMutation,
    SyncWriteTransaction,
} from "@/lib/sync/syncTypes";

const DELETED = Symbol("deleted");
type OverlayValue = unknown | typeof DELETED;

/**
 * Rows the server confirmed, plus an overlay of pending mutations replayed on top.
 *
 * Reads return the overlay first. Whenever confirmed data or the pending list
 * changes, the overlay is rebuilt by replaying every pending mutation, so a
 * rejected or confirmed mutation simply disappears from it.
 */
export class SyncStore {
    private readonly confirmed = new Map<string, Map<string, unknown>>();
    private overlay = new Map<string, Map<string, OverlayValue>>();
    private readonly versions = new Map<string, WritableAtom<number>>();
    private readonly listCache = new Map<
        string,
        { version: number; rows: unknown[] }
    >();

    constructor(
        private readonly mutations: ReadonlyMap<string, SyncMutation>
    ) {}

    /** A counter that increases whenever the visible rows of a table change. */
    version(table: string): ReadableAtom<number> {
        let version = this.versions.get(table);
        if (!version) {
            version = atom(0);
            this.versions.set(table, version);
        }
        return version;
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
        const version = this.version(table).get();
        const cached = this.listCache.get(table);
        if (cached && cached.version === version) return cached.rows as T[];
        const merged = new Map(this.confirmed.get(table));
        for (const [key, value] of this.overlay.get(table) ?? []) {
            if (value === DELETED) merged.delete(key);
            else merged.set(key, value);
        }
        const rows = [...merged.values()];
        this.listCache.set(table, { version, rows });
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
        const touched = new Set(this.confirmed.keys());
        this.confirmed.clear();
        for (const [table, key, value] of rows) {
            this.table(table).set(key, value);
            touched.add(table);
        }
        this.bump(touched);
    }

    /** Apply server rows; a null value deletes. Returns the tables that changed. */
    applyConfirmed(
        ops: Iterable<{ table: string; key: string; value: unknown }>
    ): Set<string> {
        const touched = new Set<string>();
        for (const op of ops) {
            if (op.value === null) {
                if (this.confirmed.get(op.table)?.delete(op.key))
                    touched.add(op.table);
            } else {
                this.table(op.table).set(op.key, op.value);
                touched.add(op.table);
            }
        }
        this.bump(touched);
        return touched;
    }

    /** Rebuild the overlay from the pending mutations, in order. */
    replay(pending: readonly SyncPendingMutation[]): void {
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
        this.overlay = next;
        const touched = new Set<string>();
        for (const table of new Set([...previous.keys(), ...next.keys()])) {
            if (!sameRows(previous.get(table), next.get(table)))
                touched.add(table);
        }
        this.bump(touched);
    }

    private table(name: string): Map<string, unknown> {
        let table = this.confirmed.get(name);
        if (!table) this.confirmed.set(name, (table = new Map()));
        return table;
    }

    private bump(tables: Iterable<string>): void {
        for (const table of tables) {
            const version = this.version(table) as WritableAtom<number>;
            version.set(version.get() + 1);
        }
    }
}

function sameRows(
    a: Map<string, OverlayValue> | undefined,
    b: Map<string, OverlayValue> | undefined
): boolean {
    if (!a?.size && !b?.size) return true;
    if (!a || !b || a.size !== b.size) return false;
    for (const [key, value] of a) {
        if (b.get(key) !== value) return false;
    }
    return true;
}
