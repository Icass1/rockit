import type {
    NavigationPinResponse,
    QueueResponse,
    SessionResponse,
    ThemePreference,
    VocabularyResponse,
} from "@/dto";

/**
 * What the app shell starts from: the last values this device saw. All of it
 * may be out of date, so each part is shown and then loaded again.
 */
export interface DeviceBootState {
    session: SessionResponse;
    vocabulary: VocabularyResponse;
    theme: ThemePreference;
    queue?: QueueResponse;
    pins: NavigationPinResponse[];
}
