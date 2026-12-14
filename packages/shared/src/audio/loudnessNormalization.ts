import type { AudioLoudnessResponse } from "@/dto";
import { isSong, isVideo, type TPlayableMedia } from "@/models/types/media";

/** Integrated loudness every measured song is brought towards. */
export const NORMALIZATION_TARGET_LUFS = -14;
/** Highest true peak a boost may produce; quieter songs keep their dynamics. */
export const NORMALIZATION_PEAK_CEILING_DBTP = -1;
/**
 * Output held back while normalization is on, so quiet songs can be turned up
 * through a player volume that cannot exceed 1. It also caps every boost.
 */
export const NORMALIZATION_HEADROOM_DB = 4;

/**
 * Gain in decibels that brings a measurement to the target, before headroom.
 *
 * Loud songs are always turned down. Quiet songs are turned up only while their
 * true peak stays under the ceiling, and never by more than the headroom.
 */
export function loudnessGainDb(loudness: AudioLoudnessResponse): number {
    const { integratedLufs, truePeakDbtp } = loudness;
    if (!Number.isFinite(integratedLufs) || !Number.isFinite(truePeakDbtp))
        return 0;
    const desired = NORMALIZATION_TARGET_LUFS - integratedLufs;
    if (desired <= 0) return desired;
    const peakRoom = Math.max(
        0,
        NORMALIZATION_PEAK_CEILING_DBTP - truePeakDbtp
    );
    return Math.min(desired, peakRoom, NORMALIZATION_HEADROOM_DB);
}

/**
 * Linear volume factor (0..1] a player multiplies its volume by.
 *
 * With normalization off this is 1. With it on, media without a measurement
 * (still being analyzed, not downloaded, radio) plays as if it were already at the
 * target, so it is not louder than the normalized songs around it.
 */
export function loudnessNormalizationFactor(
    media: TPlayableMedia | null | undefined,
    enabled: boolean
): number {
    if (!enabled) return 1;
    const loudness =
        media && (isSong(media) || isVideo(media)) ? media.loudness : null;
    const gainDb = loudness ? loudnessGainDb(loudness) : 0;
    return Math.min(1, 10 ** ((gainDb - NORMALIZATION_HEADROOM_DB) / 20));
}
