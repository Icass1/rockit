import { describe, expect, it } from "vitest";
import { structuralShare } from "../../../packages/shared/src/lib/sync/engine/structuralShare";

describe("structuralShare", () => {
    it("returns the previous value when nothing changed", () => {
        const prev = { a: [1, { b: "x" }], c: null };
        const next = { a: [1, { b: "x" }], c: null };
        expect(structuralShare(prev, next)).toBe(prev);
    });

    it("keeps unchanged parts and replaces only the changed path", () => {
        const prev = {
            rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
            meta: { n: 3 },
        };
        const next = {
            rows: [{ id: 1 }, { id: 20 }, { id: 3 }],
            meta: { n: 3 },
        };
        const shared = structuralShare(prev, next);
        expect(shared).toEqual(next);
        expect(shared).not.toBe(prev);
        expect(shared.meta).toBe(prev.meta);
        expect(shared.rows[0]).toBe(prev.rows[0]);
        expect(shared.rows[1]).not.toBe(prev.rows[1]);
        expect(shared.rows[2]).toBe(prev.rows[2]);
    });

    it("notices added, removed and reordered entries", () => {
        expect(structuralShare([1, 2], [1, 2, 3])).toEqual([1, 2, 3]);
        expect(structuralShare({ a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
        const prev = { a: 1 };
        expect(structuralShare(prev, { b: 1 })).toEqual({ b: 1 });
        expect(structuralShare([1, 2], [2, 1])).toEqual([2, 1]);
    });

    it("treats undefined and missing keys as different", () => {
        const prev: Record<string, unknown> = { a: undefined };
        const next = structuralShare(prev, { b: undefined });
        expect(next).not.toBe(prev);
    });

    it("compares class instances by identity", () => {
        const date = new Date(0);
        expect(structuralShare({ d: date }, { d: new Date(0) }).d).not.toBe(
            date
        );
    });
});
