import { loudnessGainDb } from "@/audio/loudnessNormalization";
import type { MediaInfoResponse, MediaLoudnessInfo } from "@/dto";
import type { MediaInfoSection } from "@/models/interfaces/mediaInfo";
import type { TMediaWithSearch } from "@/models/types/media";
import type { Vocabulary } from "@/models/types/vocabulary";

/** Use the same units and missing-value policy on web and native. */
export function getMediaInfoSections(
    media: TMediaWithSearch,
    info: MediaInfoResponse | undefined,
    v: Vocabulary,
    language: string
): MediaInfoSection[] {
    const number = (value: number): string =>
        new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(
            value
        );
    const unit = (
        value: number | null | undefined,
        template: string,
        divisor = 1
    ): string | undefined =>
        value != null && value > 0
            ? template.replace("{value}", number(value / divisor))
            : undefined;
    const section = (
        title: string,
        rows: [string, string | number | null | undefined][]
    ): MediaInfoSection => ({
        title,
        rows: rows.map(([label, value]) => ({
            label,
            value:
                value === undefined || value === null || value === ""
                    ? v.MEDIA_INFO_UNKNOWN
                    : String(value),
        })),
    });
    const durationMs =
        info?.durationMs ?? ("duration_ms" in media ? media.duration_ms : null);
    const duration = durationMs != null ? Math.round(durationMs / 1000) : null;
    const album = "album" in media ? media.album : undefined;
    const general: [string, string | number | null | undefined][] = [
        [v.MEDIA_INFO_NAME, media.name],
        [v.MEDIA_INFO_PUBLIC_ID, media.publicId],
        [v.MEDIA_INFO_TYPE, media.type === "video" ? v.VIDEO : v.SONG],
        [
            v.ARTISTS,
            "artists" in media
                ? media.artists.map((artist) => artist.name).join(", ")
                : undefined,
        ],
        [v.MEDIA_INFO_PROVIDER, media.provider],
        [
            v.DURATION,
            duration === null
                ? undefined
                : `${Math.floor(duration / 60)}:${String(duration % 60).padStart(2, "0")}`,
        ],
    ];
    if (album) {
        general.push(
            [v.ALBUM, album.name],
            [v.MEDIA_INFO_RELEASE, album.releaseDate]
        );
    }
    if ("genre" in media && media.genre)
        general.push([v.MEDIA_INFO_GENRE, media.genre]);
    if ("trackNumber" in media && media.trackNumber > 0)
        general.push([v.MEDIA_INFO_TRACK, media.trackNumber]);
    if ("discNumber" in media && media.discNumber > 0)
        general.push([v.MEDIA_INFO_DISC, media.discNumber]);
    const sections = [section(v.MEDIA_INFO_GENERAL, general)];
    if (!info || info.status === "unavailable") return sections;
    sections.push(
        section(v.MEDIA_INFO_FILE, [
            [v.MEDIA_INFO_CONTAINER, info.container],
            [
                v.MEDIA_INFO_SIZE,
                unit(info.sizeBytes, v.MEDIA_INFO_MIB, 1024 * 1024),
            ],
            [
                v.MEDIA_INFO_TOTAL_BITRATE,
                unit(info.bitrateBps, v.MEDIA_INFO_KBPS, 1000),
            ],
        ])
    );
    info.audioStreams.forEach((audio, index) => {
        sections.push(
            section(
                `${v.MEDIA_INFO_AUDIO}${info.audioStreams.length > 1 ? ` ${index + 1}` : ""}`,
                [
                    [v.MEDIA_INFO_CODEC, audio.codec],
                    [v.MEDIA_INFO_PROFILE, audio.profile],
                    [
                        v.MEDIA_INFO_SAMPLE_RATE,
                        unit(audio.sampleRateHz, v.MEDIA_INFO_KHZ, 1000),
                    ],
                    [
                        v.MEDIA_INFO_BITRATE,
                        unit(audio.bitrateBps, v.MEDIA_INFO_KBPS, 1000),
                    ],
                    [
                        v.MEDIA_INFO_BIT_DEPTH,
                        unit(audio.bitDepth, v.MEDIA_INFO_BITS),
                    ],
                    [v.MEDIA_INFO_CHANNELS, audio.channels],
                    [v.MEDIA_INFO_CHANNEL_LAYOUT, audio.channelLayout],
                    [
                        v.MEDIA_INFO_COMPRESSION,
                        audio.lossless === null
                            ? undefined
                            : audio.lossless
                              ? v.MEDIA_INFO_LOSSLESS
                              : v.MEDIA_INFO_LOSSY,
                    ],
                    ...(audio.language
                        ? [
                              [v.MEDIA_INFO_LANGUAGE, audio.language] as [
                                  string,
                                  string,
                              ],
                          ]
                        : []),
                ]
            )
        );
    });
    if (info.loudness)
        sections.push(
            section(
                v.MEDIA_INFO_LOUDNESS,
                loudnessRows(info.loudness, v, language)
            )
        );
    info.videoStreams.forEach((video, index) => {
        sections.push(
            section(
                `${v.MEDIA_INFO_VIDEO}${info.videoStreams.length > 1 ? ` ${index + 1}` : ""}`,
                [
                    [v.MEDIA_INFO_CODEC, video.codec],
                    [v.MEDIA_INFO_PROFILE, video.profile],
                    [
                        v.MEDIA_INFO_RESOLUTION,
                        video.width && video.height
                            ? `${video.width} × ${video.height}`
                            : undefined,
                    ],
                    [
                        v.MEDIA_INFO_FRAME_RATE,
                        unit(video.frameRate, v.MEDIA_INFO_FPS),
                    ],
                    [
                        v.MEDIA_INFO_BITRATE,
                        unit(video.bitrateBps, v.MEDIA_INFO_KBPS, 1000),
                    ],
                    [
                        v.MEDIA_INFO_BIT_DEPTH,
                        unit(video.bitDepth, v.MEDIA_INFO_BITS),
                    ],
                    [v.MEDIA_INFO_PIXEL_FORMAT, video.pixelFormat],
                    [v.MEDIA_INFO_ASPECT_RATIO, video.aspectRatio],
                    [v.MEDIA_INFO_COLOR_SPACE, video.colorSpace],
                    [v.MEDIA_INFO_COLOR_TRANSFER, video.colorTransfer],
                    [v.MEDIA_INFO_COLOR_PRIMARIES, video.colorPrimaries],
                ]
            )
        );
    });
    return sections;
}

function loudnessRows(
    loudness: MediaLoudnessInfo,
    v: Vocabulary,
    language: string
): [string, string][] {
    const { status, integratedLufs, truePeakDbtp } = loudness;
    if (
        status !== "ready" ||
        integratedLufs === null ||
        truePeakDbtp === null
    ) {
        const reason = {
            ready: v.MEDIA_INFO_LOUDNESS_PENDING,
            pending: v.MEDIA_INFO_LOUDNESS_PENDING,
            silent: v.MEDIA_INFO_LOUDNESS_SILENT,
            failed: v.MEDIA_INFO_LOUDNESS_FAILED,
            disabled: v.MEDIA_INFO_LOUDNESS_DISABLED,
        }[status];
        return [[v.MEDIA_INFO_INTEGRATED_LOUDNESS, reason]];
    }
    const decibels = (value: number, template: string, signed = false) =>
        template.replace(
            "{value}",
            new Intl.NumberFormat(language, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
                signDisplay: signed ? "exceptZero" : "auto",
            }).format(value)
        );
    return [
        [
            v.MEDIA_INFO_INTEGRATED_LOUDNESS,
            decibels(integratedLufs, v.MEDIA_INFO_LUFS),
        ],
        [v.MEDIA_INFO_TRUE_PEAK, decibels(truePeakDbtp, v.MEDIA_INFO_DBTP)],
        [
            // The gain toward the target, the same one the players apply.
            v.MEDIA_INFO_NORMALIZATION_GAIN,
            decibels(
                loudnessGainDb({ integratedLufs, truePeakDbtp }),
                v.MEDIA_INFO_DB,
                true
            ),
        ],
    ];
}
