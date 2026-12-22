import type { QueueResponse, SessionResponse } from "@/dto";
import type { QueueManager } from "@/lib/managers/queueManager";

export interface InitialPlayback {
    queue?: QueueResponse;
    session?: SessionResponse;
    /** Kept on the device by an earlier visit, so it may be out of date. */
    provisional?: boolean;
}

export interface QueueContextValue {
    initial: InitialPlayback;
    manager: QueueManager;
}
