import { describe, expect, it } from "vitest";
import type {
    SyncCollectionRow,
    SyncLibraryRow,
} from "../../../packages/shared/src/dto";
import { libraryCommands } from "../../../packages/shared/src/lib/sync/domain/commands/libraryCommands";
import { likeCommands } from "../../../packages/shared/src/lib/sync/domain/commands/likeCommands";
import { playlistCommands } from "../../../packages/shared/src/lib/sync/domain/commands/playlistCommands";
import { rockitSyncMutations } from "../../../packages/shared/src/lib/sync/domain/mutations/rockitSyncMutations";
import { SYNC_MUTATIONS } from "../../../packages/shared/src/lib/sync/domain/mutations/syncMutationNames";
import { SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/tables/syncTableNames";
import type { SyncWriteTransaction } from "../../../packages/shared/src/models/interfaces/syncEngine";

const VIEWER = { publicId: "me", username: "Me" };
const AT = "2026-01-01T00:00:00.000Z";

/** Rows by table, with the optimistic mutations applied through commands. */
function store(rows: Record<string, Record<string, unknown>>): {
    tx: SyncWriteTransaction;
    rows: Record<string, Record<string, unknown>>;
    mutate<A>(name: string, args: A): string;
} {
    const tx: SyncWriteTransaction = {
        get: <T>(table: string, key: string) =>
            rows[table]?.[key] as T | undefined,
        put: (table, key, value) => {
            rows[table] = { ...rows[table], [key]: value };
        },
        delete: (table, key) => {
            const { [key]: _, ...rest } = rows[table] ?? {};
            rows[table] = rest;
        },
    };
    const mutations = new Map(
        rockitSyncMutations(VIEWER).map((m) => [m.name, m])
    );
    return {
        tx,
        rows,
        mutate(name, args) {
            const mutation = mutations.get(name);
            if (!mutation) throw new Error(`No mutation ${name}`);
            mutation.apply(tx, args);
            return name;
        },
    };
}

function playlist(entries: string[]): SyncCollectionRow {
    return {
        publicId: "p1",
        summary: {
            type: "playlist",
            description: null,
            provider: "",
            publicId: "p1",
            url: "/playlist/p1",
            providerUrl: "",
            name: "Mix",
            contributors: [
                { userPublicId: "me", username: "Me", role: "OWNER" },
            ],
            imageUrl: "",
            owner: {
                type: "artist",
                genre: null,
                provider: "",
                publicId: "me",
                url: "",
                providerUrl: "",
                name: "Me",
                imageUrl: "",
                dominantColor: "",
            },
            playableCount: entries.length,
        },
        entries: entries.map((publicId) => ({
            publicId,
            type: "song",
            addedAt: AT,
        })),
    };
}

function withPlaylist(entries: string[]): ReturnType<typeof store> {
    return store({
        [SYNC_TABLES.collections]: { p1: playlist(entries) },
        [SYNC_TABLES.library]: {
            p1: { publicId: "p1", type: "playlist", addedAt: AT },
        },
    });
}

function entriesOf(s: ReturnType<typeof store>): string[] {
    const row = s.rows[SYNC_TABLES.collections].p1 as SyncCollectionRow;
    return row.entries.map((e) => e.publicId);
}

describe("playlist mutations", () => {
    it("reorders an entry before another or to the end", () => {
        const s = withPlaylist(["a", "b", "c"]);
        playlistCommands.reorder(s, "p1", "c", "a");
        expect(entriesOf(s)).toEqual(["c", "a", "b"]);
        playlistCommands.reorder(s, "p1", "c", null);
        expect(entriesOf(s)).toEqual(["a", "b", "c"]);
        // A neighbor that is gone moves the entry to the end; a missing entry
        // or moving before itself changes nothing.
        playlistCommands.reorder(s, "p1", "a", "gone");
        expect(entriesOf(s)).toEqual(["b", "c", "a"]);
        playlistCommands.reorder(s, "p1", "gone", "b");
        playlistCommands.reorder(s, "p1", "b", "b");
        expect(entriesOf(s)).toEqual(["b", "c", "a"]);
    });

    it("adds a media the device does not hold when the caller knows its type", () => {
        const s = withPlaylist([]);
        playlistCommands.addMedia(s, "p1", "unknown");
        expect(entriesOf(s)).toEqual([]);
        playlistCommands.addMedia(s, "p1", "r1", "station");
        const row = s.rows[SYNC_TABLES.collections].p1 as SyncCollectionRow;
        expect(row.entries.map((e) => [e.publicId, e.type])).toEqual([
            ["r1", "radio"],
        ]);
    });

    it("hides a disabled entry and waits for the server to show it again", () => {
        const s = withPlaylist(["a", "b"]);
        playlistCommands.setDisabled(s, "p1", "b", true);
        expect(entriesOf(s)).toEqual(["a"]);
        playlistCommands.setDisabled(s, "p1", "b", false);
        expect(entriesOf(s)).toEqual(["a"]);
    });

    it("deletes the playlist and its library row", () => {
        const s = withPlaylist(["a"]);
        playlistCommands.delete(s, "p1");
        expect(s.rows[SYNC_TABLES.collections]).toEqual({});
        expect(s.rows[SYNC_TABLES.library]).toEqual({});
    });

    it("adds, re-roles and removes contributors, never the viewer", () => {
        const s = withPlaylist([]);
        const roles = (): string[] => {
            const row = s.rows[SYNC_TABLES.collections].p1 as SyncCollectionRow;
            return row.summary.type === "playlist"
                ? row.summary.contributors.map((c) => `${c.username}:${c.role}`)
                : [];
        };
        const friend = { publicId: "u2", username: "Ana" };
        playlistCommands.addContributor(s, "p1", friend, "EDITOR");
        playlistCommands.addContributor(s, "p1", friend, "VIEWER");
        playlistCommands.addContributor(s, "p1", VIEWER, "VIEWER");
        expect(roles()).toEqual(["Me:OWNER", "Ana:VIEWER"]);
        playlistCommands.removeContributor(s, "p1", "me");
        playlistCommands.removeContributor(s, "p1", "u2");
        expect(roles()).toEqual(["Me:OWNER"]);
    });
});

describe("library mutations", () => {
    it("adds with the known type, keeps an existing row and removes", () => {
        const s = store({
            [SYNC_TABLES.collections]: { p1: playlist([]) },
        });
        // The device holds p1, so its own type wins over the caller's.
        libraryCommands.add(s, { publicId: "p1", type: "album" });
        libraryCommands.add(s, { publicId: "s1", type: "song" });
        const library = s.rows[SYNC_TABLES.library] as Record<
            string,
            SyncLibraryRow
        >;
        expect(library.p1.type).toBe("playlist");
        expect(library.s1.type).toBe("song");
        const first = library.s1.addedAt;
        libraryCommands.add(s, { publicId: "s1", type: "song" });
        expect((s.rows[SYNC_TABLES.library].s1 as SyncLibraryRow).addedAt).toBe(
            first
        );
        libraryCommands.remove(s, "s1");
        expect(Object.keys(s.rows[SYNC_TABLES.library])).toEqual(["p1"]);
    });

    it("lists a media added without a type only when the device knows it", () => {
        const s = store({
            [SYNC_TABLES.collections]: { p1: playlist([]) },
        });
        libraryCommands.add(s, { publicId: "p1" });
        libraryCommands.add(s, { publicId: "unknown" });
        // The server's row brings the unknown one, with its type.
        expect(Object.keys(s.rows[SYNC_TABLES.library])).toEqual(["p1"]);
        expect((s.rows[SYNC_TABLES.library].p1 as SyncLibraryRow).type).toBe(
            "playlist"
        );
    });

    it("sends the media public id, its type and the time", () => {
        const calls: Array<{ name: string; args: unknown }> = [];
        const client = {
            mutate<A>(name: string, args: A): string {
                calls.push({ name, args });
                return name;
            },
        };
        libraryCommands.add(client, { publicId: "s1", type: "song" });
        libraryCommands.remove(client, "s1");
        expect(calls).toEqual([
            {
                name: SYNC_MUTATIONS.libraryAdd,
                args: {
                    mediaPublicId: "s1",
                    type: "song",
                    at: expect.any(String),
                },
            },
            {
                name: SYNC_MUTATIONS.libraryRemove,
                args: { mediaPublicId: "s1" },
            },
        ]);
    });
});

describe("like mutations", () => {
    it("likes several media at once, keeps the first date and unlikes", () => {
        const s = store({});
        likeCommands.like(s, ["s1", "s2"]);
        const likes = s.rows[SYNC_TABLES.likes] as Record<
            string,
            { publicId: string; addedAt: string }
        >;
        expect(Object.keys(likes)).toEqual(["s1", "s2"]);
        expect(likes.s1.publicId).toBe("s1");
        const first = likes.s1.addedAt;
        likeCommands.toggle(s, "s3", false);
        likeCommands.like(s, ["s1"]);
        expect(
            (s.rows[SYNC_TABLES.likes].s1 as { addedAt: string }).addedAt
        ).toBe(first);
        likeCommands.unlike(s, ["s1", "s3"]);
        likeCommands.toggle(s, "s2", true);
        expect(s.rows[SYNC_TABLES.likes]).toEqual({});
    });

    it("sends nothing for an empty list", () => {
        const calls: string[] = [];
        const client = {
            mutate<A>(name: string, _args: A): string {
                calls.push(name);
                return name;
            },
        };
        likeCommands.like(client, []);
        likeCommands.unlike(client, []);
        likeCommands.like(client, ["s1"]);
        expect(calls).toEqual([SYNC_MUTATIONS.likeAdd]);
    });
});
