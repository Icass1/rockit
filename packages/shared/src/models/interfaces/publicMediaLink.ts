import type { BaseMediaPlayerManager } from "@/managers/baseMediaPlayerManager";
import type { IRockItContainer } from "@/rockit/rockitRef";

/** A shared `/?media=<id>&t=<seconds>` selection. */
export interface PublicMediaLink {
    publicId: string;
    timestamp?: number;
}

/** The application surface needed to open a shared media link. */
export interface PublicMediaLinkHost extends Pick<
    IRockItContainer,
    "queueManager" | "notificationManager" | "vocabularyManager" | "http"
> {
    init(): Promise<void>;
    mediaPlayerManager: BaseMediaPlayerManager & {
        readonly durationAtom: { get(): number };
    };
    playerUIManager: { show(): void };
}
