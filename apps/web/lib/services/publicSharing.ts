import { publicMediaPath, type TMedia } from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";

export async function copyPublicMediaLink(
    media: TMedia,
    timestamp?: number
): Promise<void> {
    const url = new URL(
        publicMediaPath(media, timestamp),
        window.location.origin
    ).href;
    try {
        await navigator.clipboard.writeText(url);
        rockIt.notificationManager.notifySuccess(
            rockIt.vocabularyManager.vocabulary.SHARING_LINK_COPIED
        );
    } catch {
        console.log(url);
        rockIt.notificationManager.notifyError(
            rockIt.vocabularyManager.vocabulary.SHARING_LINK_ERROR
        );
    }
}

export async function copyPublicMediaLinkAtCurrentTime(
    media: TMedia
): Promise<void> {
    if (
        (media.type !== "song" && media.type !== "video") ||
        rockIt.queueManager.currentMedia?.publicId !== media.publicId
    )
        return;
    await copyPublicMediaLink(
        media,
        rockIt.mediaPlayerManager.currentTimeAtom.get()
    );
}
