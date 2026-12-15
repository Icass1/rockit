import { DeviceEventEmitter, NativeModules } from "react-native";

interface BackgroundTimerModule {
    startBackgroundTimer(id: number, delayMs: number): void;
    clearBackgroundTimer(id: number): void;
}

interface BackgroundTimer {
    callback: (...args: unknown[]) => void;
    args: unknown[];
    delay: number;
    repeat: boolean;
}

type TimerCallback = (...args: unknown[]) => void;
type ScheduleTimer = (
    callback: TimerCallback,
    delay?: number,
    ...args: unknown[]
) => unknown;
type ClearTimer = (id?: unknown) => void;
type RequestFrame = (callback: (time: number) => void) => unknown;
interface TimerGlobals {
    setTimeout: ScheduleTimer;
    setInterval: ScheduleTimer;
    clearTimeout: ClearTimer;
    clearInterval: ClearTimer;
    requestAnimationFrame?: RequestFrame;
    cancelAnimationFrame?: ClearTimer;
}

// Far above React Native's own incrementing ids, so clear calls can tell them apart.
const FIRST_TIMER_ID = 1_000_000_000;

/**
 * React Native fires JS timers on display frames, which stop while the screen
 * is off. With the new architecture this includes zero-delay timeouts, which
 * `fetch` uses to resolve every response. While a headless task runs, these
 * wrappers send new timers through a native Handler so locked-screen startup
 * does not stall.
 */
export class BackgroundTimers {
    private timers = new Map<number, BackgroundTimer>();
    private nextId = FIRST_TIMER_ID;
    private activeTasks = 0;
    private installed = false;

    constructor(
        private native:
            | Partial<BackgroundTimerModule>
            | undefined = NativeModules.RockItMedia,
        private globals: TimerGlobals = globalThis as unknown as TimerGlobals
    ) {}

    get supported(): boolean {
        return (
            typeof this.native?.startBackgroundTimer === "function" &&
            typeof this.native.clearBackgroundTimer === "function"
        );
    }

    async run<T>(task: () => Promise<T>): Promise<T> {
        if (!this.supported) return task();
        this.install();
        this.activeTasks++;
        try {
            return await task();
        } finally {
            this.activeTasks--;
        }
    }

    private install(): void {
        if (this.installed) return;
        this.installed = true;
        const original: TimerGlobals = {
            setTimeout: this.globals.setTimeout,
            setInterval: this.globals.setInterval,
            clearTimeout: this.globals.clearTimeout,
            clearInterval: this.globals.clearInterval,
            requestAnimationFrame: this.globals.requestAnimationFrame,
            cancelAnimationFrame: this.globals.cancelAnimationFrame,
        };
        DeviceEventEmitter.addListener("backgroundTimer", (id: number) =>
            this.fire(id)
        );
        const schedule =
            (repeat: boolean, fallback: ScheduleTimer): ScheduleTimer =>
            (callback, delay = 0, ...args) => {
                if (this.activeTasks === 0 || typeof callback !== "function")
                    return fallback(callback, delay, ...args);
                const id = this.nextId++;
                this.timers.set(id, { callback, args, delay, repeat });
                this.native!.startBackgroundTimer!(id, Math.max(0, delay));
                return id;
            };
        const clear =
            (fallback: ClearTimer): ClearTimer =>
            (id) => {
                if (typeof id === "number" && this.timers.delete(id)) {
                    this.native!.clearBackgroundTimer!(id);
                    return;
                }
                fallback(id);
            };
        this.globals.setTimeout = schedule(false, original.setTimeout);
        this.globals.setInterval = schedule(true, original.setInterval);
        this.globals.clearTimeout = clear(original.clearTimeout);
        this.globals.clearInterval = clear(original.clearInterval);
        const requestFrame = original.requestAnimationFrame;
        const cancelFrame = original.cancelAnimationFrame;
        if (requestFrame && cancelFrame) {
            // React Native implements animation frames as zero-delay timers.
            const timeout = this.globals.setTimeout;
            this.globals.requestAnimationFrame = (callback) =>
                this.activeTasks === 0
                    ? requestFrame(callback)
                    : timeout(() => callback(performance.now()));
            this.globals.cancelAnimationFrame = clear(cancelFrame);
        }
    }

    private fire(id: number): void {
        const timer = this.timers.get(id);
        if (!timer) return;
        if (timer.repeat)
            this.native!.startBackgroundTimer!(id, Math.max(1, timer.delay));
        else this.timers.delete(id);
        timer.callback(...timer.args);
    }
}

export const backgroundTimers = new BackgroundTimers();
