import { publicMediaPath, SITE_URL, type TMedia } from "@rockit/shared";
import { setStringAsync } from "expo-clipboard";
import { rockIt } from "@/lib/rockit/rockIt";

export async function copyPublicMediaLink(
    media: TMedia,
    timestamp?: number
): Promise<void> {
    const { vocabulary } = rockIt.vocabularyManager;
    try {
        const copied = await setStringAsync(
            `${SITE_URL.replace(/\/+$/, "")}${publicMediaPath(media, timestamp)}`
        );
        if (!copied) throw new Error("Clipboard unavailable");
        rockIt.notificationManager.notifySuccess(
            vocabulary.SHARING_LINK_COPIED
        );
    } catch {
        rockIt.notificationManager.notifyError(vocabulary.SHARING_LINK_ERROR);
    }
}

export async function copyPublicMediaLinkAtCurrentTime(
    media: TMedia
): Promise<void> {
    if (rockIt.queueManager.currentMedia?.publicId !== media.publicId) return;
    await copyPublicMediaLink(
        media,
        rockIt.mediaPlayerManager.currentTimeAtom.get()
    );
}
