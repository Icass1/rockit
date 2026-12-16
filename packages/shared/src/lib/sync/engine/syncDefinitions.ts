import type {
    SyncEventDefinition,
    SyncMutation,
    SyncMutationDefinition,
    SyncTable,
    SyncTableDefinition,
} from "@/models/interfaces/syncEngine";

/** The full name of a table's index: ``<table>.<index>``. */
export function syncIndexName(table: string, index: string): string {
    return `${table}.${index}`;
}

export function defineSyncTable<T>(
    definition: SyncTableDefinition<T>
): SyncTable {
    const references = definition.references;
    const indexes = definition.indexes
        ? Object.fromEntries(
              Object.entries(definition.indexes).map(([name, values]) => [
                  name,
                  (row: unknown) => values(row as T),
              ])
          )
        : undefined;
    return {
        name: definition.name,
        schema: definition.schema,
        references: references ? (row) => references(row as T) : undefined,
        indexes,
    };
}

export function defineSyncMutation<A>(
    definition: SyncMutationDefinition<A>
): SyncMutation {
    return {
        name: definition.name,
        apply: (tx, args) => definition.apply(tx, args as A),
    };
}

export function defineSyncEvent<A>(
    definition: SyncEventDefinition<A>
): SyncMutation {
    const apply = definition.apply;
    return {
        name: definition.name,
        apply: apply ? (tx, args) => apply(tx, args as A) : () => undefined,
        deferred: true,
    };
}
