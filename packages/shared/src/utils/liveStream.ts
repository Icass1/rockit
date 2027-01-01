import { BACKEND_URL } from "@/environment";
import { BaseHttp } from "@/http/baseHttp";

const LIVE_STREAM_PATH = /\/downloader\/stream\/([^/?#]+)\/audio$/;

/** Where a song can be heard while the downloader is still fetching it. */
export function getLiveStreamUrl(downloadPublicId: string): string {
    return `${BACKEND_URL}${BaseHttp.getStreamAudioURL(downloadPublicId)}`;
}

/** The download behind a live URL, or undefined for any other source. */
export function getLiveStreamId(uri: string | undefined): string | undefined {
    const id = uri?.match(LIVE_STREAM_PATH)?.[1];
    return id === undefined ? undefined : decodeURIComponent(id);
}
