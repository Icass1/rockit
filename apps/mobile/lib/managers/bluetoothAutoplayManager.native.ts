import { atom } from "nanostores";
import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import type {
    BluetoothAutoplayNativeModule,
    BluetoothAutoplayPreferences,
    BluetoothAutoplaySettings,
} from "@/models/interfaces/bluetoothAutoplay";
import { vocabularyManager } from "@/lib/managers/vocabularyManager";
import { toasterManager } from "@/lib/toasterManager";

/** Preferences live in Android storage so the receiver can filter a cold launch. */
export class BluetoothAutoplayManager {
    readonly settingsAtom = atom<BluetoothAutoplaySettings | null>(null);
    readonly busyAtom = atom(false);
    private timer?: ReturnType<typeof setTimeout>;
    private generation = 0;
    private play?: () => void;
    private waiters: ((played: boolean) => void)[] = [];

    constructor(
        private native:
            BluetoothAutoplayNativeModule | undefined = Platform.OS ===
        "android"
            ? NativeModules.RockItMedia
            : undefined
    ) {}

    get supported(): boolean {
        return typeof this.native?.getBluetoothSettings === "function";
    }

    async refresh(): Promise<void> {
        if (!this.supported || this.busyAtom.get()) return;
        this.busyAtom.set(true);
        try {
            this.settingsAtom.set(await this.native!.getBluetoothSettings());
        } catch {
            this.reportError();
        } finally {
            this.busyAtom.set(false);
        }
    }

    async update(
        changes: Partial<BluetoothAutoplayPreferences>
    ): Promise<void> {
        const current = this.settingsAtom.get();
        if (!current || this.busyAtom.get()) return;
        this.generation++;
        clearTimeout(this.timer);
        this.busyAtom.set(true);
        try {
            if (changes.enabled && !(await this.requestPermission())) return;
            const next = { ...current, ...changes };
            await this.native!.setBluetoothSettings(
                next.enabled,
                next.selectedOnly,
                next.openOnConnect,
                next.selectedDevices
            );
            this.settingsAtom.set(await this.native!.getBluetoothSettings());
        } catch {
            this.reportError();
        } finally {
            this.busyAtom.set(false);
        }
    }

    async loadDevices(): Promise<void> {
        if (!this.supported || this.busyAtom.get()) return;
        this.busyAtom.set(true);
        try {
            if (await this.requestPermission()) {
                this.settingsAtom.set(
                    await this.native!.getBluetoothSettings()
                );
            }
        } catch {
            this.reportError();
        } finally {
            this.busyAtom.set(false);
        }
    }

    toggleDevice(address: string, selected: boolean): Promise<void> {
        const devices = this.settingsAtom.get()?.selectedDevices ?? [];
        return this.update({
            selectedDevices: selected
                ? [...new Set([...devices, address])]
                : devices.filter((device) => device !== address),
        });
    }

    async openBackgroundSettings(): Promise<void> {
        try {
            await this.native?.openBluetoothBackgroundSettings();
        } catch {
            this.reportError();
        }
    }

    async openLaunchSettings(): Promise<void> {
        try {
            await this.native?.openBluetoothLaunchSettings();
        } catch {
            this.reportError();
        }
    }

    private async requestPermission(): Promise<boolean> {
        if (Number(Platform.Version) < 31) return true;
        const result = await PermissionsAndroid.request(
            PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT
        );
        if (result === PermissionsAndroid.RESULTS.GRANTED) return true;
        toasterManager.notifyError(
            vocabularyManager.vocabulary.AUDIO_BLUETOOTH_PERMISSION
        );
        return false;
    }

    private reportError(): void {
        toasterManager.notifyError(vocabularyManager.vocabulary.ERROR);
    }

    start(play: () => void): void {
        this.play = play;
        // LockScreenManager starts after authentication and queue restoration.
        this.connectionChanged();
    }

    connectionChanged(): void {
        const generation = ++this.generation;
        clearTimeout(this.timer);
        if (!this.play || !this.supported) {
            this.settle(false);
            return;
        }
        this.timer = setTimeout(() => void this.consume(generation), 500);
    }

    /** Check for a pending connection and resolve once autoplay has played or given up. */
    run(): Promise<boolean> {
        return new Promise((resolve) => {
            this.waiters.push(resolve);
            this.connectionChanged();
        });
    }

    private settle(played: boolean): void {
        const waiters = this.waiters;
        this.waiters = [];
        waiters.forEach((resolve) => resolve(played));
    }

    private async consume(generation: number): Promise<void> {
        if (generation !== this.generation) return;
        try {
            const result = await this.native!.consumeBluetoothAutoplay();
            if (generation !== this.generation) return;
            if (result === "waiting") {
                this.timer = setTimeout(
                    () => void this.consume(generation),
                    500
                );
                return;
            }
            if (result === "play") this.play?.();
            this.settle(result === "play");
        } catch {
            // Permission revocation or a missing output must never start audio.
            if (generation === this.generation) this.settle(false);
        }
    }

    stop(): void {
        this.generation++;
        clearTimeout(this.timer);
        this.play = undefined;
        this.native?.clearBluetoothAutoplay?.();
        this.settle(false);
    }
}

export const bluetoothAutoplayManager = new BluetoothAutoplayManager();
