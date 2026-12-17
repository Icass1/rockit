import { HttpResult, MediaResponse, TMedia } from "@rockit/shared";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

/** Likes live in the synced copy: read ``useIsLiked`` and write ``useLikeCommands``. */
export class MediaManager {
    getMedia(publicId: string): Promise<HttpResult<MediaResponse>> {
        return Http.getMediaAsync(publicId);
    }

    async downloadMedia(media: TMedia): Promise<void> {
        await rockIt.downloaderManager.startDownloadAsync(
            media.publicId,
            media.name
        );
    }
}
