// @vitest-environment jsdom
import {
    HttpResult,
    LibraryMediasResponseSchema,
    type SessionResponse,
} from "@rockit/shared";
import { useLibraryFolders } from "@rockit/ui/headless/useLibraryFolders";
import { useLibraryPreferences } from "@rockit/ui/headless/useLibraryPreferences";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(cleanup);

const ok = <T,>(result: T) =>
    new HttpResult<T>({ ok: true, code: 200, message: "OK", result });
const fail = () =>
    new HttpResult<never>({
        ok: false,
        code: 409,
        message: "Conflict",
        detail: "Library folder is not empty",
    });

const library = () =>
    LibraryMediasResponseSchema.parse({
        albums: [],
        playlists: [],
        songs: [],
        videos: [],
        stations: [],
        shared: [],
        folders: [{ publicId: "live", name: "Live" }],
    });

const http = () => ({
    createLibraryFolder: vi.fn(),
    updateLibraryFolder: vi.fn(),
    deleteLibraryFolder: vi.fn(),
    moveLibraryMedia: vi.fn(),
});

describe("library folders", () => {
    it("keeps moves when a screen comes back with the same response", async () => {
        const api = http();
        api.moveLibraryMedia.mockResolvedValue(ok({}));
        const data = library();
        const first = renderHook(() => useLibraryFolders(api, data));
        await act(() => first.result.current.moveMedia("song", "live"));
        expect(api.moveLibraryMedia).toHaveBeenCalledWith("song", {
            folderPublicId: "live",
        });
        first.unmount();

        const second = renderHook(() => useLibraryFolders(api, data));
        expect(second.result.current.state?.locations).toEqual({
            song: "live",
        });
        act(() => second.result.current.forgetMedia("song"));
        expect(second.result.current.state?.locations).toEqual({});
    });

    it("leaves folders unchanged and reports a rejected change", async () => {
        const api = http();
        api.deleteLibraryFolder.mockResolvedValue(fail());
        const data = library();
        const { result } = renderHook(() => useLibraryFolders(api, data));
        await act(async () => {
            expect(await result.current.deleteFolder("live")).toBe(false);
        });
        expect(result.current.error).toBe(true);
        expect(result.current.saving).toBe(false);
        expect(result.current.state?.folders).toHaveLength(1);
    });

    it("sends the whole folder when one field changes", async () => {
        const api = http();
        const data = library();
        const color = "#ec167d";
        api.updateLibraryFolder.mockResolvedValue(
            ok({ ...data.folders[0], color })
        );
        const { result } = renderHook(() => useLibraryFolders(api, data));
        await act(() =>
            result.current.updateFolder(data.folders[0], { color })
        );
        expect(api.updateLibraryFolder).toHaveBeenCalledWith("live", {
            name: "Live",
            parentPublicId: null,
            color,
        });
        expect(result.current.state?.folders[0].color).toBe(color);
    });
});

describe("library preferences", () => {
    it("applies choices at once and saves them in order", async () => {
        const releases: (() => void)[] = [];
        const save = vi.fn(
            () => new Promise<void>((resolve) => releases.push(resolve))
        );
        const session = {
            username: "listener",
            libraryView: "grid",
            librarySort: "default",
            libraryFilter: "all",
        } as SessionResponse;
        const { result } = renderHook(() =>
            useLibraryPreferences(session, save)
        );
        expect(result.current.preferences.view).toBe("grid");
        act(() => {
            result.current.update({ sort: "asc" });
            result.current.update({ sort: "desc" });
        });
        expect(result.current.preferences).toEqual({
            view: "grid",
            sort: "desc",
            filter: "all",
        });
        await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
        await act(async () => releases[0]());
        await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
        expect(save).toHaveBeenLastCalledWith({
            view: "grid",
            sort: "desc",
            filter: "all",
        });
    });
});
