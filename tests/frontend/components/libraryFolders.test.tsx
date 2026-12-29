// @vitest-environment jsdom
import {
    HttpResult,
    LibraryMediasResponseSchema,
    type SessionResponse,
} from "@rockit/shared";
import { libraryFolderCovers } from "@rockit/ui/headless/libraryFolderCovers";
import {
    canMoveLibraryFolder,
    libraryFolderPath,
} from "@rockit/ui/headless/libraryFolderTree";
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
    moveLibrarySelection: vi.fn(),
    dissolveLibraryFolder: vi.fn(),
});

describe("library folders", () => {
    it("promotes a batch and its sibling folders when ungrouping", async () => {
        const api = http();
        api.moveLibrarySelection.mockResolvedValue(ok({}));
        api.dissolveLibraryFolder.mockResolvedValue(ok({}));
        const data = library();
        data.folders.push({
            publicId: "child",
            parentPublicId: "live",
            color: null,
            name: "Child",
        });
        const { result } = renderHook(() => useLibraryFolders(api, data));
        await act(() => result.current.moveSelection(["one", "two"], "live"));
        expect(result.current.state?.locations).toEqual({
            one: "live",
            two: "live",
        });
        await act(() => result.current.deleteFolder("live", true));
        expect(api.dissolveLibraryFolder).toHaveBeenCalledWith("live");
        expect(result.current.state?.locations).toEqual({});
        expect(result.current.state?.folders).toEqual([
            { ...data.folders[1], parentPublicId: null },
        ]);
    });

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

    it("shares changes with a page that loaded the library before", async () => {
        const api = http();
        api.moveLibraryMedia.mockResolvedValue(ok({}));
        const [libraryPage, folderPage] = [library(), library()];
        const first = renderHook(() => useLibraryFolders(api, libraryPage));
        const second = renderHook(() => useLibraryFolders(api, folderPage));
        await act(() => second.result.current.moveMedia("song", "live"));
        expect(first.result.current.state?.locations).toEqual({ song: "live" });

        const newer = library();
        const reloaded = renderHook(() => useLibraryFolders(api, newer));
        expect(reloaded.result.current.state?.locations).toEqual({});
    });

    it("runs quick changes one after another", async () => {
        const api = http();
        const releases: (() => void)[] = [];
        api.moveLibraryMedia.mockImplementation(
            () => new Promise((resolve) => releases.push(() => resolve(ok({}))))
        );
        const data = library();
        const { result } = renderHook(() => useLibraryFolders(api, data));
        let moves: Promise<boolean>[] = [];
        await act(async () => {
            moves = ["one", "two"].map((id) =>
                result.current.moveMedia(id, "live")
            );
        });
        expect(api.moveLibraryMedia).toHaveBeenCalledTimes(1);
        await act(async () => releases[0]());
        expect(api.moveLibraryMedia).toHaveBeenCalledTimes(2);
        await act(async () => releases[1]());
        expect(await Promise.all(moves)).toEqual([true, true]);
        expect(result.current.state?.locations).toEqual({
            one: "live",
            two: "live",
        });
    });

    it("leaves folders unchanged after a rejected change", async () => {
        const api = http();
        api.deleteLibraryFolder.mockResolvedValue(fail());
        const data = library();
        const { result } = renderHook(() => useLibraryFolders(api, data));
        await act(async () => {
            expect(await result.current.deleteFolder("live")).toBe(false);
        });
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

describe("library folder tree", () => {
    const folder = (publicId: string, parentPublicId: string | null) => ({
        publicId,
        parentPublicId,
        name: publicId,
        color: null,
    });
    const [live, acoustic, demos] = [
        folder("live", null),
        folder("acoustic", "live"),
        folder("demos", null),
    ];
    const folders = [live, acoustic, demos];

    it("lists the path from the outermost folder", () => {
        expect(libraryFolderPath(folders, "acoustic")).toEqual([
            live,
            acoustic,
        ]);
        expect(libraryFolderPath(folders, null)).toEqual([]);
    });

    it("keeps a folder out of itself and what it contains", () => {
        expect(canMoveLibraryFolder(folders, live, "live")).toBe(false);
        expect(canMoveLibraryFolder(folders, live, "acoustic")).toBe(false);
        expect(canMoveLibraryFolder(folders, live, null)).toBe(false);
        expect(canMoveLibraryFolder(folders, live, "demos")).toBe(true);
        expect(canMoveLibraryFolder(folders, acoustic, null)).toBe(true);
    });

    it("previews what is inside, subfolders included", () => {
        const covers = libraryFolderCovers(
            [
                { publicId: "a", imageUrl: "/a.png" },
                { publicId: "b", imageUrl: "/b.png" },
                { publicId: "c", imageUrl: null },
            ],
            { folders, locations: { a: "acoustic", b: "live", c: "demos" } }
        );
        expect(covers.get("live")).toEqual(["/b.png", "/a.png"]);
        expect(covers.get("acoustic")).toEqual(["/a.png"]);
        expect(covers.get("demos")).toEqual([]);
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
