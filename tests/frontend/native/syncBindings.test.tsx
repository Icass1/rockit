import { MemorySyncStorage } from "@rockit/shared/lib/sync/memorySyncStorage";
import type { SyncSocket } from "@rockit/shared/lib/sync/syncTypes";
import {
    SyncProvider,
    useSyncClient,
    useSyncQuery,
    useSyncStatus,
    useViewer,
    type SyncAdapters,
} from "@rockit/ui/headless/sync";
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Pressable, Text, View } from "react-native";

class IdleSocket implements SyncSocket {
    readyState = 0;
    onopen = null;
    onmessage = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror = null;
    send(): void {}
    close(code = 1000, reason = ""): void {
        this.readyState = 3;
        this.onclose?.({ code, reason });
    }
}

function Screen() {
    const client = useSyncClient();
    const viewer = useViewer();
    const status = useSyncStatus();
    const name = useSyncQuery(
        (reader) => reader.get<{ name: string }>("items", "a")?.name ?? "none",
        []
    );
    return (
        <View>
            <Text>{`${viewer.username}: ${name}`}</Text>
            <Text>{`phase ${status.phase}`}</Text>
            <Pressable
                accessibilityRole="button"
                onPress={() =>
                    client.store.applyConfirmed([
                        { table: "items", key: "a", value: { name: "Synced" } },
                    ])
                }
            >
                <Text>Apply</Text>
            </Pressable>
        </View>
    );
}

it("runs the shared sync bindings under React Native", async () => {
    const resume = new Set<() => void>();
    const adapters: SyncAdapters = {
        createStorage: () => new MemorySyncStorage(),
        createSocket: () => new IdleSocket(),
        subscribeToResume: (listener) => {
            resume.add(listener);
            return () => resume.delete(listener);
        },
    };
    const { unmount } = await render(
        <SyncProvider
            url="ws://fixture.invalid/sync/v1"
            viewer={{ publicId: "alice", username: "Alice" }}
            adapters={adapters}
            fallback={<Text>Loading</Text>}
        >
            <Screen />
        </SyncProvider>
    );
    expect(await screen.findByText("Alice: none")).toBeTruthy();
    expect(resume.size).toBe(1);

    await act(async () => {
        await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
    });
    expect(screen.getByText("Alice: Synced")).toBeTruthy();

    await unmount();
    expect(resume.size).toBe(0);
});
