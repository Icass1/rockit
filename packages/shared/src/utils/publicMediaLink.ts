import type {
    PublicMediaLink,
    PublicMediaLinkHost,
} from "@/models/interfaces/publicMediaLink";
import {
    getMediaDuration,
    isQueueable,
    type TMedia,
} from "@/models/types/media";

export function parsePublicMediaTimestamp(
    value: string | null | undefined
): number | undefined {
    if (!value || !/^\d+(?:\.\d+)?$/.test(value)) return undefined;
    const seconds = Number(value);
    return Number.isFinite(seconds) ? seconds : undefined;
}

/** Internal links never depend on a provider URL or the sender's account. */
export function publicMediaPath(
    media: Pick<TMedia, "type" | "publicId">,
    timestamp?: number
): string {
    const id = encodeURIComponent(media.publicId);
    if (
        media.type === "album" ||
        media.type === "playlist" ||
        media.type === "artist"
    )
        return `/${media.type}/${id}`;
    const path = `/?media=${id}`;
    if (
        (media.type === "song" || media.type === "video") &&
        timestamp !== undefined &&
        Number.isFinite(timestamp) &&
        timestamp >= 0
    )
        return `${path}&t=${Math.floor(timestamp)}`;
    return path;
}

/** Wait for session and queue bootstrap before applying a URL selection. */
export async function openPublicMediaLink(
    host: PublicMediaLinkHost,
    { publicId, timestamp }: PublicMediaLink,
    isCurrent: () => boolean
): Promise<void> {
    await host.init();
    if (!isCurrent()) return;
    await host.queueManager.init();
    if (!isCurrent()) return;
    const response = await host.http.getMediaAsync(publicId);
    if (!isCurrent()) return;
    if (!response.isOk() || !isQueueable(response.result.media)) {
        host.notificationManager.notifyError(
            host.vocabularyManager.vocabulary.QUEUE_MEDIA_NOT_FOUND
        );
        return;
    }
    host.mediaPlayerManager.pause();
    host.queueManager.setMedia([response.result.media], "");
    host.queueManager.moveToMedia(publicId);
    host.playerUIManager.show();
    if (
        timestamp === undefined ||
        !Number.isFinite(timestamp) ||
        timestamp < 0 ||
        response.result.media.type === "station" ||
        host.queueManager.currentMedia?.publicId !== publicId
    )
        return;

    const queueIdentity = host.queueManager.queueIdentity;
    const queueMediaId = host.queueManager.currentQueueMediaId;
    await host.mediaPlayerManager.setMedia();
    if (
        !isCurrent() ||
        host.queueManager.queueIdentity !== queueIdentity ||
        host.queueManager.currentQueueMediaId !== queueMediaId ||
        host.queueManager.currentMedia?.publicId !== publicId
    )
        return;
    const duration =
        host.mediaPlayerManager.durationAtom.get() ||
        getMediaDuration(response.result.media);
    host.mediaPlayerManager.setCurrentTime(
        duration && Number.isFinite(duration) && duration > 0
            ? Math.min(timestamp, duration)
            : timestamp
    );
}
