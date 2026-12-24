import type { BaseVideoResponse } from "@/dto";

/** Width / height of a video; 16:9 for videos saved offline before it was known. */
export function videoAspectRatio(
    video: Partial<Pick<BaseVideoResponse, "aspectRatio">>
): number {
    return video.aspectRatio ?? 16 / 9;
}
