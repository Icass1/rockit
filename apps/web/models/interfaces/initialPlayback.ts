import type { QueueResponse, SessionResponse } from "@/dto";
import type { QueueManager } from "@/lib/managers/queueManager";

export interface InitialPlayback {
    queue?: QueueResponse;
    session?: SessionResponse;
    /** The page was kept on the device, so this data may be out of date. */
    provisional?: boolean;
}

export interface QueueContextValue {
    initial: InitialPlayback;
    manager: QueueManager;
}
