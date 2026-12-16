import type { SyncClient } from "@rockit/shared/lib/sync/engine/syncClient";
import type {
    SyncRejection,
    SyncStatus,
} from "@rockit/shared/models/interfaces/syncEngine";
import type { Vocabulary } from "@rockit/shared/models/types/vocabulary";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { SyncBootstrapScreen } from "@rockit/ui/primitives/SyncBootstrapScreen";
import { SyncDiagnosticsPanel } from "@rockit/ui/primitives/SyncDiagnosticsPanel";
import { SyncRejectionToast } from "@rockit/ui/primitives/SyncRejectionToast";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import english from "../../../packages/shared/src/i18n/en.json";
import { createAtom } from "../../../packages/shared/src/lib/store";

const vocabulary = english as unknown as Vocabulary;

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

describe("sync feedback under React Native", () => {
    it("shows the bootstrap screen and a dismissible rejection toast", async () => {
        const rejections = createAtom<SyncRejection | null>(null);
        const status = createAtom<SyncStatus>(STATUS);
        const client = { rejections, status } as unknown as SyncClient;
        await render(
            <SyncClientContext.Provider value={client}>
                <SyncBootstrapScreen vocabulary={vocabulary} locale="en" />
                <SyncRejectionToast vocabulary={vocabulary} />
            </SyncClientContext.Provider>
        );
        expect(screen.getByText("50% copied")).toBeTruthy();
        await act(async () =>
            rejections.set({
                mutationId: "m1",
                name: "playlist.rename",
                error: "SYNC_PLAYLIST_FORBIDDEN",
            })
        );
        expect(
            screen.getByText(vocabulary.SYNC_REJECTED_PLAYLIST_FORBIDDEN)
        ).toBeTruthy();
        await act(async () => {
            await fireEvent.press(
                screen.getByRole("button", {
                    name: vocabulary.SYNC_REJECTED_DISMISS,
                })
            );
        });
        expect(screen.queryByTestId("sync-rejection-toast")).toBeNull();
        await act(async () =>
            status.set({ ...STATUS, phase: "live", hasData: true })
        );
        expect(screen.queryByTestId("sync-bootstrap-screen")).toBeNull();
    });

    it("shows the diagnostics panel", async () => {
        const client = {
            rejections: createAtom<SyncRejection | null>(null),
            status: createAtom<SyncStatus>(STATUS),
            diagnostics: () => ({
                phase: "live",
                cursor: 7,
                pendingMutations: 1,
                roundTripMs: 120,
                rows: { library: 5 },
            }),
        } as unknown as SyncClient;
        await render(
            <SyncClientContext.Provider value={client}>
                <SyncDiagnosticsPanel vocabulary={vocabulary} />
            </SyncClientContext.Provider>
        );
        expect(
            screen.getByText(vocabulary.SYNC_DIAGNOSTICS_TITLE)
        ).toBeTruthy();
        expect(screen.getByText("120 ms")).toBeTruthy();
        expect(screen.getByText("library")).toBeTruthy();
    });
});
