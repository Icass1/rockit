import { BluetoothAutoplayManager } from "@mobile/lib/managers/bluetoothAutoplayManager.native";
import type {
    BluetoothAutoplayNativeModule,
    BluetoothAutoplaySettings,
} from "@mobile/models/interfaces/bluetoothAutoplay";
import { PermissionsAndroid, Platform } from "react-native";

jest.mock(
    "@/lib/managers/vocabularyManager",
    () => ({
        vocabularyManager: {
            vocabulary: {
                ERROR: "Error",
                AUDIO_BLUETOOTH_PERMISSION: "Permission required",
            },
        },
    }),
    { virtual: true }
);
jest.mock(
    "@/lib/toasterManager",
    () => ({
        toasterManager: { notifyError: jest.fn() },
    }),
    { virtual: true }
);

let native: jest.Mocked<BluetoothAutoplayNativeModule>;
let manager: BluetoothAutoplayManager;
let settings: BluetoothAutoplaySettings;

beforeEach(() => {
    jest.useFakeTimers();
    settings = {
        enabled: false,
        selectedOnly: true,
        openOnConnect: false,
        selectedDevices: [],
        devices: [{ address: "car", name: "Car" }],
        permissionGranted: true,
        canOpenAutomatically: false,
        canStartInBackground: true,
    };
    native = {
        getBluetoothSettings: jest.fn(async () => ({ ...settings })),
        setBluetoothSettings: jest.fn(
            async (enabled, selectedOnly, openOnConnect, devices) => {
                settings = {
                    ...settings,
                    enabled,
                    selectedOnly,
                    openOnConnect,
                    selectedDevices: devices,
                };
            }
        ),
        consumeBluetoothAutoplay: jest.fn(async () => null),
        clearBluetoothAutoplay: jest.fn(),
        openBluetoothLaunchSettings: jest.fn(async () => {}),
        openBluetoothBackgroundSettings: jest.fn(async () => {}),
    };
    manager = new BluetoothAutoplayManager(native);
});
afterEach(() => {
    manager.stop();
    jest.useRealTimers();
    jest.restoreAllMocks();
});

it("waits for the Bluetooth output, then resumes once after queue initialization", async () => {
    const play = jest.fn();
    native.consumeBluetoothAutoplay
        .mockResolvedValueOnce("waiting")
        .mockResolvedValueOnce("play");
    manager.start(play);
    expect(play).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(500);
    expect(play).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(500);
    expect(play).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(5000);
    expect(play).toHaveBeenCalledTimes(1);
});

it("resolves a headless run once autoplay plays", async () => {
    const play = jest.fn();
    manager.start(play);
    await jest.advanceTimersByTimeAsync(500);
    native.consumeBluetoothAutoplay
        .mockResolvedValueOnce("waiting")
        .mockResolvedValueOnce("play");
    const run = manager.run();
    await jest.advanceTimersByTimeAsync(1000);
    await expect(run).resolves.toBe(true);
    expect(play).toHaveBeenCalledTimes(1);
});

it("resolves a headless run without playing when nothing is pending", async () => {
    const play = jest.fn();
    manager.start(play);
    const run = manager.run();
    await jest.advanceTimersByTimeAsync(500);
    await expect(run).resolves.toBe(false);
    expect(play).not.toHaveBeenCalled();
});

it("resolves a headless run when the player never started", async () => {
    await expect(manager.run()).resolves.toBe(false);
    expect(native.consumeBluetoothAutoplay).not.toHaveBeenCalled();
});

it("resolves a pending headless run on logout", async () => {
    native.consumeBluetoothAutoplay.mockResolvedValue("waiting");
    manager.start(jest.fn());
    const run = manager.run();
    await jest.advanceTimersByTimeAsync(500);
    manager.stop();
    await expect(run).resolves.toBe(false);
});

it("does not start playback for an ignored, disconnected or expired native request", async () => {
    const play = jest.fn();
    manager.start(play);
    await jest.advanceTimersByTimeAsync(1000);
    expect(play).not.toHaveBeenCalled();
    expect(native.consumeBluetoothAutoplay).toHaveBeenCalledTimes(1);
});

it("discards an in-flight connection result after a disconnect", async () => {
    const play = jest.fn();
    let complete!: (result: "play") => void;
    native.consumeBluetoothAutoplay.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                complete = resolve;
            })
    );
    manager.start(play);
    await jest.advanceTimersByTimeAsync(500);
    manager.connectionChanged();
    complete("play");
    await jest.advanceTimersByTimeAsync(500);
    expect(play).not.toHaveBeenCalled();
});

it("cancels pending autoplay on logout", async () => {
    const play = jest.fn();
    native.consumeBluetoothAutoplay.mockResolvedValue("waiting");
    manager.start(play);
    await jest.advanceTimersByTimeAsync(500);
    manager.stop();
    await jest.advanceTimersByTimeAsync(5000);
    expect(play).not.toHaveBeenCalled();
    expect(native.clearBluetoothAutoplay).toHaveBeenCalled();
    expect(native.consumeBluetoothAutoplay).toHaveBeenCalledTimes(1);
});

it("restores saved device choices in a new manager and persists removals", async () => {
    await manager.refresh();
    await manager.toggleDevice("car", true);
    await manager.update({ openOnConnect: true });
    const restarted = new BluetoothAutoplayManager(native);
    await restarted.refresh();
    expect(restarted.settingsAtom.get()).toMatchObject({
        selectedOnly: true,
        openOnConnect: true,
        selectedDevices: ["car"],
    });
    await restarted.toggleDevice("car", false);
    expect(settings.selectedDevices).toEqual([]);
});

it("leaves autoplay disabled when Nearby devices permission is denied", async () => {
    jest.spyOn(Platform, "Version", "get").mockReturnValue(35);
    jest.spyOn(PermissionsAndroid, "request").mockResolvedValue(
        PermissionsAndroid.RESULTS.DENIED
    );
    await manager.refresh();
    await manager.update({ enabled: true });
    expect(native.setBluetoothSettings).not.toHaveBeenCalled();
    expect(manager.settingsAtom.get()?.enabled).toBe(false);
    expect(manager.busyAtom.get()).toBe(false);
});

it("does not show an unsaved preference when Android storage fails", async () => {
    await manager.refresh();
    native.setBluetoothSettings.mockRejectedValueOnce(new Error("unavailable"));
    await manager.update({ openOnConnect: true });
    expect(manager.settingsAtom.get()?.openOnConnect).toBe(false);
    expect(manager.busyAtom.get()).toBe(false);
});
