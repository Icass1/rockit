// @vitest-environment jsdom
import { createAtom, type Vocabulary } from "@rockit/shared";
import {
    syncBootstrapView,
    SyncClientContext,
    syncRejectionMessage,
} from "@rockit/ui/headless/sync";
import { SyncBootstrapScreen } from "@rockit/ui/primitives/SyncBootstrapScreen";
import { SyncDiagnosticsPanel } from "@rockit/ui/primitives/SyncDiagnosticsPanel";
import { SyncRejectionToast } from "@rockit/ui/primitives/SyncRejectionToast";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import english from "../../../packages/shared/src/i18n/en.json";
import type { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import type {
    SyncDiagnostics,
    SyncRejection,
    SyncStatus,
} from "../../../packages/shared/src/models/interfaces/syncEngine";

afterEach(cleanup);

const vocabulary = english as unknown as Vocabulary;

const STATUS: SyncStatus = {
    phase: "bootstrapping",
    hasData: false,
    progress: 0.426,
    cursor: null,
    pendingMutations: 0,
    error: null,
    storagePersisted: null,
    storageEvicted: false,
};

/** Just the atoms the feedback components read. */
function stubClient(status: SyncStatus = STATUS) {
    const rejections = createAtom<SyncRejection | null>(null);
    const statusAtom = createAtom<SyncStatus>(status);
    const client = {
        rejections,
        status: statusAtom,
    } as unknown as SyncClient;
    return { client, rejections, status: statusAtom };
}

const rejection = (mutationId: string, error: string): SyncRejection => ({
    mutationId,
    name: "playlist.rename",
    error,
});

describe("syncRejectionMessage", () => {
    it("explains a known code and falls back for others", () => {
        expect(
            syncRejectionMessage(
                rejection("m1", "SYNC_PLAYLIST_NOT_FOUND"),
                vocabulary
            )
        ).toBe(vocabulary.SYNC_REJECTED_PLAYLIST_NOT_FOUND);
        expect(
            syncRejectionMessage(rejection("m1", "SOMETHING_NEW"), vocabulary)
        ).toBe(vocabulary.SYNC_REJECTED);
    });
});

describe("SyncRejectionToast", () => {
    it("shows the latest rejection until it is dismissed", () => {
        const { client, rejections } = stubClient();
        render(
            <SyncClientContext.Provider value={client}>
                <SyncRejectionToast vocabulary={vocabulary} />
            </SyncClientContext.Provider>
        );
        expect(screen.queryByTestId("sync-rejection-toast")).toBeNull();
        act(() =>
            rejections.set(rejection("m1", "SYNC_PLAYLIST_NAME_TOO_LONG"))
        );
        expect(
            screen.getByText(vocabulary.SYNC_REJECTED_PLAYLIST_NAME_TOO_LONG)
        ).toBeTruthy();
        fireEvent.click(
            screen.getByRole("button", {
                name: vocabulary.SYNC_REJECTED_DISMISS,
            })
        );
        expect(screen.queryByTestId("sync-rejection-toast")).toBeNull();
        act(() => rejections.set(rejection("m2", "SYNC_MEDIA_NOT_FOUND")));
        expect(
            screen.getByText(vocabulary.SYNC_REJECTED_MEDIA_NOT_FOUND)
        ).toBeTruthy();
    });

    it("hides itself after a while", () => {
        vi.useFakeTimers();
        try {
            const { client, rejections } = stubClient();
            render(
                <SyncClientContext.Provider value={client}>
                    <SyncRejectionToast vocabulary={vocabulary} />
                </SyncClientContext.Provider>
            );
            act(() => rejections.set(rejection("m1", "SYNC_X")));
            expect(screen.getByTestId("sync-rejection-toast")).toBeTruthy();
            act(() => vi.advanceTimersByTime(6000));
            expect(screen.queryByTestId("sync-rejection-toast")).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("syncBootstrapView", () => {
    it("shows progress while bootstrapping and the step otherwise", () => {
        expect(syncBootstrapView(STATUS, vocabulary, "en")).toEqual({
            title: vocabulary.SYNC_BOOTSTRAP_TITLE,
            description: vocabulary.SYNC_BOOTSTRAP_DESCRIPTION,
            detail: "42% copied",
            progress: 0.426,
        });
        for (const [phase, key] of [
            ["connecting", "SYNC_BOOTSTRAP_CONNECTING"],
            ["offline", "SYNC_BOOTSTRAP_OFFLINE"],
            ["unsupported", "SYNC_BOOTSTRAP_UNSUPPORTED"],
            ["error", "SYNC_BOOTSTRAP_ERROR"],
        ] as const)
            expect(
                syncBootstrapView({ ...STATUS, phase }, vocabulary, "en")
            ).toMatchObject({ detail: vocabulary[key], progress: null });
    });

    it("hides while the device's copy is still being read", () => {
        expect(
            syncBootstrapView({ ...STATUS, phase: "loading" }, vocabulary, "en")
        ).toBeNull();
    });

    it("hides once the device holds the data or nobody is signed in", () => {
        expect(
            syncBootstrapView(
                { ...STATUS, phase: "live", hasData: true },
                vocabulary,
                "en"
            )
        ).toBeNull();
        expect(
            syncBootstrapView(
                { ...STATUS, phase: "signed-out" },
                vocabulary,
                "en"
            )
        ).toBeNull();
    });
});

describe("SyncBootstrapScreen", () => {
    it("follows the bootstrap and disappears when it ends", () => {
        const { client, status } = stubClient();
        render(
            <SyncClientContext.Provider value={client}>
                <SyncBootstrapScreen vocabulary={vocabulary} locale="en" />
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("42% copied")).toBeTruthy();
        act(() => status.set({ ...STATUS, progress: 0.9 }));
        expect(screen.getByText("90% copied")).toBeTruthy();
        act(() =>
            status.set({ ...STATUS, phase: "live", hasData: true, progress: 1 })
        );
        expect(screen.queryByTestId("sync-bootstrap-screen")).toBeNull();
    });
});

describe("SyncDiagnosticsPanel", () => {
    it("shows the client's diagnostics and refreshes them", () => {
        vi.useFakeTimers();
        try {
            const { client } = stubClient();
            let diagnostics: SyncDiagnostics = {
                phase: "live",
                cursor: 12,
                pendingMutations: 2,
                roundTripMs: null,
                rows: { library: 3, media: 40 },
            };
            Object.assign(client, { diagnostics: () => diagnostics });
            render(
                <SyncClientContext.Provider value={client}>
                    <SyncDiagnosticsPanel vocabulary={vocabulary} />
                </SyncClientContext.Provider>
            );
            const panel = screen.getByTestId("sync-diagnostics-panel");
            expect(panel.textContent).toContain(
                vocabulary.SYNC_DIAGNOSTICS_TITLE
            );
            expect(panel.textContent).toContain(
                `${vocabulary.SYNC_DIAGNOSTICS_PENDING}2`
            );
            expect(panel.textContent).toContain(
                `${vocabulary.SYNC_DIAGNOSTICS_ROUND_TRIP}–`
            );
            expect(panel.textContent).toContain("media40");
            diagnostics = { ...diagnostics, roundTripMs: 87.4, cursor: 13 };
            act(() => vi.advanceTimersByTime(1000));
            expect(panel.textContent).toContain(
                `${vocabulary.SYNC_DIAGNOSTICS_ROUND_TRIP}87 ms`
            );
            expect(panel.textContent).toContain(
                `${vocabulary.SYNC_DIAGNOSTICS_CURSOR}13`
            );
        } finally {
            vi.useRealTimers();
        }
    });
});
