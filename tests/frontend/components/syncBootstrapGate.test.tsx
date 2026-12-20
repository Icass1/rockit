// @vitest-environment jsdom
import { createAtom } from "@rockit/shared";
import {
    isSyncBootstrapping,
    SyncBootstrapGate,
    SyncClientContext,
} from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import type { SyncStatus } from "../../../packages/shared/src/models/interfaces/syncEngine";

afterEach(cleanup);

const STATUS: SyncStatus = {
    phase: "bootstrapping",
    hasData: false,
    progress: 0.5,
    cursor: null,
    pendingMutations: 0,
    error: null,
    storagePersisted: null,
    storageEvicted: false,
};

const gate = (
    <SyncBootstrapGate screen={<p>first sync</p>}>
        <p>app</p>
    </SyncBootstrapGate>
);

describe("SyncBootstrapGate", () => {
    it("renders only the screen until the account is on the device", () => {
        const status = createAtom<SyncStatus>(STATUS);
        const client = { status } as unknown as SyncClient;
        render(
            <SyncClientContext.Provider value={client}>
                {gate}
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("first sync")).toBeTruthy();
        expect(screen.queryByText("app")).toBeNull();

        act(() => status.set({ ...STATUS, phase: "live", hasData: true }));
        expect(screen.getByText("app")).toBeTruthy();
        expect(screen.queryByText("first sync")).toBeNull();
    });

    it("renders the app while the copy is read unless asked to hold", () => {
        const status = createAtom<SyncStatus>({ ...STATUS, phase: "loading" });
        const client = { status } as unknown as SyncClient;
        render(
            <SyncClientContext.Provider value={client}>
                {gate}
                <SyncBootstrapGate screen={<p>held sync</p>} holdWhileLoading>
                    <p>held app</p>
                </SyncBootstrapGate>
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("app")).toBeTruthy();
        expect(screen.queryByText("held app")).toBeNull();
        expect(screen.queryByText("held sync")).toBeNull();

        act(() => status.set(STATUS));
        expect(screen.getByText("held sync")).toBeTruthy();

        act(() => status.set({ ...STATUS, phase: "live", hasData: true }));
        expect(screen.getByText("held app")).toBeTruthy();
    });

    it("renders the app without a client", () => {
        render(gate);
        expect(screen.getByText("app")).toBeTruthy();
    });
});

describe("isSyncBootstrapping", () => {
    it("gates every phase without data except reading storage and signed out", () => {
        for (const phase of [
            "connecting",
            "bootstrapping",
            "catching-up",
            "offline",
            "unsupported",
            "error",
        ] as const)
            expect(isSyncBootstrapping({ ...STATUS, phase })).toBe(true);
        for (const phase of ["loading", "signed-out"] as const)
            expect(isSyncBootstrapping({ ...STATUS, phase })).toBe(false);
        expect(
            isSyncBootstrapping({ ...STATUS, phase: "offline", hasData: true })
        ).toBe(false);
        expect(isSyncBootstrapping(null)).toBe(false);
    });
});
