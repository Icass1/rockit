import { BackgroundTimers } from "@mobile/lib/rockit/backgroundTimers.native";
import { DeviceEventEmitter } from "react-native";

const original = {
    setTimeout: jest.fn((..._args: unknown[]) => "frame-timer"),
    setInterval: jest.fn((..._args: unknown[]) => "frame-interval"),
    clearTimeout: jest.fn(),
    clearInterval: jest.fn(),
};
let globals: typeof original;
let native: {
    startBackgroundTimer: jest.Mock;
    clearBackgroundTimer: jest.Mock;
};
let timers: BackgroundTimers;

beforeEach(() => {
    jest.clearAllMocks();
    DeviceEventEmitter.removeAllListeners("backgroundTimer");
    globals = { ...original };
    native = {
        startBackgroundTimer: jest.fn(),
        clearBackgroundTimer: jest.fn(),
    };
    timers = new BackgroundTimers(native, globals);
});

const fire = (id: unknown): void => {
    DeviceEventEmitter.emit("backgroundTimer", id);
};

it("runs delayed timers through native while a headless task runs", async () => {
    const callback = jest.fn();
    let release!: () => void;
    const run = timers.run(
        () =>
            new Promise<void>((resolve) => {
                release = resolve;
            })
    );
    const id = globals.setTimeout(callback, 500, "value");
    expect(original.setTimeout).not.toHaveBeenCalled();
    expect(native.startBackgroundTimer).toHaveBeenCalledWith(id, 500);
    fire(id);
    fire(id);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback).toHaveBeenCalledWith("value");
    release();
    await run;
});

it("uses React Native timers outside a headless task and for zero delays", async () => {
    await timers.run(async () => {
        globals.setTimeout(jest.fn(), 0);
    });
    expect(original.setTimeout).toHaveBeenCalledTimes(1);
    globals.setTimeout(jest.fn(), 500);
    expect(original.setTimeout).toHaveBeenCalledTimes(2);
    expect(native.startBackgroundTimer).not.toHaveBeenCalled();
});

it("clears native timers and passes other ids through", async () => {
    const callback = jest.fn();
    await timers.run(async () => {
        const id = globals.setTimeout(callback, 500);
        globals.clearTimeout(id);
        expect(native.clearBackgroundTimer).toHaveBeenCalledWith(id);
        fire(id);
    });
    globals.clearTimeout("frame-timer");
    expect(original.clearTimeout).toHaveBeenCalledWith("frame-timer");
    expect(callback).not.toHaveBeenCalled();
});

it("reschedules intervals until cleared", async () => {
    const callback = jest.fn();
    await timers.run(async () => {
        const id = globals.setInterval(callback, 250);
        fire(id);
        fire(id);
        expect(callback).toHaveBeenCalledTimes(2);
        expect(native.startBackgroundTimer).toHaveBeenCalledTimes(3);
        globals.clearInterval(id);
        fire(id);
    });
    expect(callback).toHaveBeenCalledTimes(2);
});

it("leaves timers untouched when the native module is missing", async () => {
    const plain = new BackgroundTimers(undefined, globals);
    await plain.run(async () => {
        globals.setTimeout(jest.fn(), 500);
    });
    expect(original.setTimeout).toHaveBeenCalledTimes(1);
});
