import {
    BaseSearchResultsItemSchema,
    MediaDetailsResponseSchema,
    MediaInfoResponseSchema,
} from "@/dto";
import { fallbackVocabulary, vocabularyText } from "@/i18n/vocabulary";
import { getMediaInfoSections } from "@/utils/mediaInfo";
import { describe, expect, it } from "vitest";

const v = vocabularyText(fallbackVocabulary);
const media = BaseSearchResultsItemSchema.parse({
    type: "video",
    publicId: "e35b9201-c95c-418a-a82a-5e30a45a6fc4",
    name: "Fixture video",
    provider: "Fixture",
    providerUrl: "",
    imageUrl: "",
    artists: [],
    downloaded: true,
    url: null,
});

describe("media specifications", () => {
    it("keeps sample rate, stream bitrates and total bitrate distinct", () => {
        const info = MediaInfoResponseSchema.parse({
            status: "ready",
            bitrateBps: 5256000,
            sizeBytes: 10485760,
            audioStreams: [
                {
                    codec: "aac",
                    sampleRateHz: 44100,
                    bitrateBps: 256000,
                    lossless: false,
                },
            ],
            videoStreams: [
                {
                    width: 1920,
                    height: 1080,
                    frameRate: 29.97003,
                    bitrateBps: 5000000,
                },
            ],
        });
        const sections = getMediaInfoSections(media, info, v, "en");
        const rows = sections.flatMap((section) => section.rows);
        const value = (label: string) =>
            rows.find((row) => row.label === label)?.value;
        expect(value(v.MEDIA_INFO_SAMPLE_RATE)).toBe("44.1 kHz");
        expect(value(v.MEDIA_INFO_TOTAL_BITRATE)).toBe("5,256 kbps");
        expect(value(v.MEDIA_INFO_RESOLUTION)).toBe("1920 × 1080");
        expect(value(v.MEDIA_INFO_FRAME_RATE)).toBe("29.97 fps");
        expect(value(v.MEDIA_INFO_BIT_DEPTH)).toBe(v.MEDIA_INFO_UNKNOWN);
        expect(value(v.MEDIA_INFO_COMPRESSION)).toBe(v.MEDIA_INFO_LOSSY);
        expect(value(v.MEDIA_INFO_SIZE)).toBe("10 MiB");
        expect(
            sections[2].rows.find((row) => row.label === v.MEDIA_INFO_BITRATE)
                ?.value
        ).toBe("256 kbps");
    });

    it("does not imply a lossy codec when compression is unknown", () => {
        const info = MediaInfoResponseSchema.parse({
            status: "ready",
            audioStreams: [{}],
        });
        const audio = getMediaInfoSections(media, info, v, "en")[2];
        expect(
            audio.rows.find((row) => row.label === v.MEDIA_INFO_COMPRESSION)
                ?.value
        ).toBe(v.MEDIA_INFO_UNKNOWN);
    });

    it("keeps general information available without a downloaded file", () => {
        const sections = getMediaInfoSections(media, undefined, v, "en");
        expect(sections).toHaveLength(1);
        expect(sections[0].rows[0].value).toBe(media.name);
        expect(sections[0].rows).toContainEqual({
            label: v.MEDIA_INFO_PUBLIC_ID,
            value: media.publicId,
        });
    });

    it("uses the selected language to format fractional quality values", () => {
        const info = MediaInfoResponseSchema.parse({
            status: "ready",
            audioStreams: [{ sampleRateHz: 44100 }],
        });
        const audio = getMediaInfoSections(media, info, v, "es")[2];
        expect(
            audio.rows.find((row) => row.label === v.MEDIA_INFO_SAMPLE_RATE)
                ?.value
        ).toBe("44,1 kHz");
    });
    it("adds provider genres while retaining core names and manual genre overrides", () => {
        expect(MediaDetailsResponseSchema.parse({}).details).toEqual({});
        const info = {
            ...MediaInfoResponseSchema.parse({}),
            providerDetails: MediaDetailsResponseSchema.parse({
                status: "ready",
                details: {
                    name: "Provider title",
                    artists: [{ genres: ["Jazz", "Jazz", 42] }],
                },
            }),
        };
        const rows = getMediaInfoSections(media, info, v, "en")[0].rows;
        expect(rows[0].value).toBe(media.name);
        expect(
            rows.find((row) => row.label === v.MEDIA_INFO_GENRE)?.value
        ).toBe("Jazz");
        const reviewed = { ...media, genre: "Reviewed genre" };
        expect(
            getMediaInfoSections(reviewed, info, v, "en")[0].rows.find(
                (row) => row.label === v.MEDIA_INFO_GENRE
            )?.value
        ).toBe("Reviewed genre");
    });
});
