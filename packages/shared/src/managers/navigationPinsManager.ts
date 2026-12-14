import type { NavigationPinResponse } from "@/dto";
import type { NavigationPinsServices } from "@/models/interfaces/socialServices";
import type { NavigationPinsStatus } from "@/models/types/navigationPins";
import {
    EWebSocketMessage,
    type WebSocketMessageHandler,
} from "@/models/types/webSocketMessages";
import { createArrayAtom, createAtom, type ReadonlyAtom } from "@/lib/store";

/** Personal shortcuts: no collection expansion, disk cache or optimistic permission claims. */
export class NavigationPinsManager {
    private pins = createArrayAtom<NavigationPinResponse>([]);
    private status = createAtom<NavigationPinsStatus>("idle");
    private pending = createArrayAtom<string>([]);
    private initialized = false;
    private unsubscribeSession?: () => void;
    private account = "";
    private epoch = 0;
    private request = 0;
    private tail: Promise<void> = Promise.resolve();
    private busy = new Set<string>();

    constructor(private readonly getServices: () => NavigationPinsServices) {}

    private get services(): NavigationPinsServices {
        return this.getServices();
    }

    get pinsAtom(): ReadonlyAtom<NavigationPinResponse[]> {
        return this.pins.getReadonlyAtom();
    }
    get statusAtom(): ReadonlyAtom<NavigationPinsStatus> {
        return this.status.getReadonlyAtom();
    }
    get pendingAtom(): ReadonlyAtom<string[]> {
        return this.pending.getReadonlyAtom();
    }

    start(): void {
        if (this.initialized) return;
        this.initialized = true;
        this.unsubscribeSession =
            this.services.userManager.sessionAtom.subscribe(this.syncAccount);
        this.services.webSocketManager.onMessage(
            EWebSocketMessage.NavigationPinsChanged,
            this.handleChanged
        );
    }

    stop(): void {
        this.initialized = false;
        this.unsubscribeSession?.();
        this.unsubscribeSession = undefined;
        this.services.webSocketManager.offMessage(
            EWebSocketMessage.NavigationPinsChanged,
            this.handleChanged
        );
        this.reset();
    }

    private syncAccount = (): void => {
        const key = this.services.userManager.sessionAtom.get()?.username ?? "";
        if (!this.initialized || key === this.account) return;
        this.reset();
        this.account = key;
        if (key) void this.refreshAsync();
    };

    private reset(): void {
        this.account = "";
        this.epoch++;
        this.request++;
        this.tail = Promise.resolve();
        this.busy = new Set();
        this.pins.set([]);
        this.pending.set([]);
        this.status.set("idle");
    }

    /** Server pushes the authoritative list after changes and on socket connect. */
    private handleChanged: WebSocketMessageHandler<EWebSocketMessage.NavigationPinsChanged> =
        (message) => {
            if (!this.initialized || !this.account) return;
            this.request++; // A pushed list supersedes any in-flight GET.
            this.pins.set(message.pins);
            this.status.set("ready");
        };

    async refreshAsync(): Promise<boolean> {
        if (
            !this.initialized ||
            !this.account ||
            this.busy.size ||
            this.status.get() === "loading"
        )
            return false;
        const epoch = this.epoch;
        const request = ++this.request;
        this.status.set("loading");
        try {
            const result = await this.services.http.getNavigationPinsAsync();
            if (epoch !== this.epoch || request !== this.request) return false;
            if (!result.isOk()) {
                this.status.set("error");
                return false;
            }
            this.pins.set(result.result.pins);
            this.status.set("ready");
            return true;
        } catch {
            if (epoch === this.epoch && request === this.request)
                this.status.set("error");
            return false;
        }
    }

    setPinnedAsync(publicId: string, pinned: boolean): Promise<boolean> {
        if (!this.initialized || !this.account || this.busy.has(publicId))
            return Promise.resolve(false);
        const epoch = this.epoch;
        this.request++; // An older GET must never overwrite this mutation.
        this.busy.add(publicId);
        this.pending.set([...this.busy]);
        const operation = this.tail.then(async (): Promise<boolean> => {
            if (epoch !== this.epoch) return false;
            try {
                const result = pinned
                    ? await this.services.http.pinNavigationMediaAsync({
                          publicId,
                      })
                    : await this.services.http.unpinNavigationMediaAsync(
                          publicId
                      );
                if (epoch !== this.epoch) return false;
                if (!result.isOk()) {
                    this.status.set("error");
                    this.services.notificationManager.notifyError(
                        this.services.vocabularyManager.vocabulary
                            .NAV_PINS_UPDATE_ERROR
                    );
                    return false;
                }
                this.pins.set(result.result.pins);
                this.status.set("ready");
                this.services.notificationManager.notifySuccess(
                    pinned
                        ? this.services.vocabularyManager.vocabulary
                              .NAV_PIN_ADDED
                        : this.services.vocabularyManager.vocabulary
                              .NAV_PIN_REMOVED
                );
                return true;
            } catch {
                if (epoch === this.epoch) {
                    this.status.set("error");
                    this.services.notificationManager.notifyError(
                        this.services.vocabularyManager.vocabulary
                            .NAV_PINS_UPDATE_ERROR
                    );
                }
                return false;
            } finally {
                if (epoch === this.epoch) {
                    this.busy.delete(publicId);
                    this.pending.set([...this.busy]);
                }
            }
        });
        this.tail = operation.then(() => {});
        return operation;
    }
}
