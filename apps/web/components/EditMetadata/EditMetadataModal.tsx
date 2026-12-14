"use client";

import { Fragment, useState, type JSX } from "react";
import Image from "next/image";
import {
    CONTENT_RATING_OPTIONS,
    getContentRatingValue,
    getMediaArtists,
    getMediaSubtitle,
    isSearchResult,
    isSongWithAlbum,
    type ContentRatingValue,
    type TMediaWithSearch,
} from "@rockit/shared";
import { Loader2, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useBackdropDismiss } from "@/hooks/useBackdropDismiss";
import { Http } from "@/lib/http";
import { ArtistListEditor } from "@/components/EditMetadata/ArtistListEditor";
import { LyricsCorrectionEditor } from "@/components/Lyrics/LyricsCorrectionEditor";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

interface EditMetadataModalProps {
    media: TMediaWithSearch;
    onClose: () => void;
}

interface FieldDef {
    key: string;
    label: keyof import("@rockit/shared").Vocabulary;
    value: string;
    type: "text" | "textarea";
}

function getOtherFields(media: TMediaWithSearch): FieldDef[] {
    switch (media.type) {
        case "song":
            return [
                {
                    key: "title",
                    label: "EDIT_METADATA_FIELD_TITLE",
                    value: media.name,
                    type: "text",
                },
                {
                    key: "album",
                    label: "EDIT_METADATA_FIELD_ALBUM",
                    value:
                        !isSearchResult(media) && isSongWithAlbum(media)
                            ? media.album.name
                            : "",
                    type: "text",
                },
                {
                    key: "genre",
                    label: "EDIT_METADATA_FIELD_GENRE",
                    value: "genre" in media ? (media.genre ?? "") : "",
                    type: "text",
                },
            ];
        case "video":
            return [
                {
                    key: "title",
                    label: "EDIT_METADATA_FIELD_TITLE",
                    value: media.name,
                    type: "text",
                },
                {
                    key: "genre",
                    label: "EDIT_METADATA_FIELD_GENRE",
                    value: "genre" in media ? (media.genre ?? "") : "",
                    type: "text",
                },
            ];
        case "album":
            return [
                {
                    key: "title",
                    label: "NAME",
                    value: media.name,
                    type: "text",
                },
                {
                    key: "releaseDate",
                    label: "EDIT_METADATA_FIELD_RELEASE_DATE",
                    value: isSearchResult(media)
                        ? ""
                        : (media.releaseDate ?? ""),
                    type: "text",
                },
                {
                    key: "genre",
                    label: "EDIT_METADATA_FIELD_GENRE",
                    value: "genre" in media ? (media.genre ?? "") : "",
                    type: "text",
                },
            ];
        case "artist":
            return [
                {
                    key: "title",
                    label: "NAME",
                    value: media.name,
                    type: "text",
                },
                {
                    key: "genre",
                    label: "EDIT_METADATA_FIELD_GENRE",
                    value: "genre" in media ? (media.genre ?? "") : "",
                    type: "text",
                },
            ];
        default:
            return [];
    }
}

function supportsArtists(media: TMediaWithSearch): boolean {
    return (
        media.type === "song" ||
        media.type === "video" ||
        media.type === "album"
    );
}

function normalizeArtists(artists: string[]): string[] {
    return [...new Set(artists.map((artist) => artist.trim()).filter(Boolean))];
}

function getInitialArtists(media: TMediaWithSearch): string[] {
    if (!supportsArtists(media)) return [];
    const artists = isSearchResult(media)
        ? media.artists
        : getMediaArtists(media);
    return normalizeArtists(artists.map((artist) => artist.name));
}

export default function EditMetadataModal({
    media,
    onClose,
}: EditMetadataModalProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const [fields, setFields] = useState<FieldDef[]>(() =>
        getOtherFields(media)
    );
    const initialArtists = getInitialArtists(media);
    const [artists, setArtists] = useState<string[]>(() =>
        initialArtists.length > 0 ? initialArtists : [""]
    );
    const proposedArtists = normalizeArtists(artists);
    const artistsChanged =
        supportsArtists(media) &&
        proposedArtists.length > 0 &&
        proposedArtists.join("\n") !== initialArtists.join("\n");
    const [rating, setRating] = useState<ContentRatingValue | null>(null);
    const initialRating = getContentRatingValue(
        media.type === "song" && !isSearchResult(media) ? media : {}
    );
    const [comment, setComment] = useState("");
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const isSong = media.type === "song";
    const mediaPublicId = isSearchResult(media) ? null : media.publicId;

    const handleFieldChange = (key: string, value: string): void => {
        setFields((prev) =>
            prev.map((f) => (f.key === key ? { ...f, value } : f))
        );
    };

    const hasChanges =
        rating !== null ||
        artistsChanged ||
        fields.some(
            (field) =>
                field.value.trim() &&
                field.value.trim() !==
                    getOtherFields(media)
                        .find((initial) => initial.key === field.key)
                        ?.value.trim()
        );

    const handleSubmit = async (): Promise<void> => {
        setSubmitting(true);
        setError(null);

        const changes: Record<string, string | string[]> = {};
        if (artistsChanged) changes.artist = proposedArtists;
        const initialFields = getOtherFields(media);
        for (const f of fields) {
            if (
                f.value.trim() &&
                f.value.trim() !==
                    initialFields
                        .find((initial) => initial.key === f.key)
                        ?.value.trim()
            ) {
                changes[f.key] = f.value.trim();
            }
        }

        if (rating !== null && isSong) changes.explicit = rating;
        if (!mediaPublicId) {
            setSubmitting(false);
            return;
        }

        if (Object.keys(changes).length === 0) {
            setSubmitting(false);
            return;
        }

        const result = await Http.createRequest({
            mediaPublicId,
            requestType: "METADATA",
            proposedValue: JSON.stringify(changes),
            comment: comment.trim() || null,
        });

        if (result.isOk()) {
            setSubmitted(true);
        } else {
            setError(
                typeof result.detail === "string" &&
                    Object.hasOwn($vocabulary, result.detail)
                    ? $vocabulary[result.detail as keyof typeof $vocabulary]
                    : $vocabulary.EDIT_METADATA_ERROR
            );
        }

        setSubmitting(false);
    };

    const handleClose = (): void => {
        if (!submitting) onClose();
    };
    const backdropDismiss = useBackdropDismiss<HTMLDivElement>(handleClose);

    return createPortal(
        <div
            className="overlay-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
            {...backdropDismiss}
        >
            <div className="overlay-surface flex max-h-[90vh] w-full flex-col p-5 md:max-h-[85vh] md:max-w-lg md:p-6">
                {/* Header */}
                <div className="mb-4 flex items-center justify-between">
                    <div>
                        <h2 className="text-foreground-strong text-xl font-bold">
                            {$vocabulary.EDIT_METADATA_TITLE}
                        </h2>
                        <p className="text-muted-foreground mt-0.5 text-xs">
                            {$vocabulary.EDIT_METADATA_DESCRIPTION}
                        </p>
                    </div>
                    <button
                        onClick={handleClose}
                        disabled={submitting}
                        className="text-muted-foreground hover:bg-muted hover:text-foreground-strong rounded-full p-2 transition disabled:opacity-50"
                        aria-label={$vocabulary.CANCEL}
                    >
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {/* Media info */}
                <div className="bg-muted/50 mb-4 flex items-center gap-3 rounded-xl p-3">
                    {media.imageUrl && (
                        <Image
                            src={media.imageUrl}
                            alt={media.name}
                            width={48}
                            height={48}
                            loading="eager"
                            className="h-12 w-12 shrink-0 rounded-lg object-cover"
                        />
                    )}
                    <div className="min-w-0">
                        <p className="text-foreground-strong truncate text-sm font-semibold">
                            {media.name}
                        </p>
                        <p className="text-muted-foreground truncate text-xs">
                            {getMediaSubtitle(media)}
                        </p>
                    </div>
                </div>

                {submitted ? (
                    /* Success */
                    <div className="flex flex-1 flex-col items-center justify-center py-12">
                        <div className="bg-success/10 mb-4 flex h-16 w-16 items-center justify-center rounded-full">
                            <svg
                                className="text-success-foreground h-8 w-8"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    d="M5 13l4 4L19 7"
                                />
                            </svg>
                        </div>
                        <p className="text-foreground-strong text-lg font-semibold">
                            {$vocabulary.EDIT_METADATA_SUCCESS}
                        </p>
                        <p className="text-muted-foreground mt-1 text-sm">
                            {$vocabulary.MOBILE_METADATA_REVIEW}
                        </p>
                    </div>
                ) : (
                    /* Form */
                    <div className="flex-1 space-y-3 overflow-y-auto">
                        {fields.map((field) => (
                            <Fragment key={field.key}>
                                <div>
                                    <label
                                        htmlFor={`metadata-${field.key}`}
                                        className="text-muted-foreground mb-1 block text-xs font-medium tracking-wider uppercase"
                                    >
                                        {$vocabulary[field.label]}
                                    </label>
                                    {field.type === "textarea" ? (
                                        <textarea
                                            id={`metadata-${field.key}`}
                                            value={field.value}
                                            onChange={(e): void =>
                                                handleFieldChange(
                                                    field.key,
                                                    e.target.value
                                                )
                                            }
                                            className="border-border bg-muted text-foreground-strong placeholder-subtle-foreground focus:border-primary focus:ring-primary w-full rounded-lg border p-3 text-sm transition outline-none focus:ring-1"
                                            rows={4}
                                        />
                                    ) : (
                                        <input
                                            id={`metadata-${field.key}`}
                                            type="text"
                                            value={field.value}
                                            onChange={(e): void =>
                                                handleFieldChange(
                                                    field.key,
                                                    e.target.value
                                                )
                                            }
                                            className="border-border bg-muted text-foreground-strong placeholder-subtle-foreground focus:border-primary focus:ring-primary w-full rounded-lg border px-3 py-2.5 text-sm transition outline-none focus:ring-1"
                                        />
                                    )}
                                </div>
                                {field.key === "title" &&
                                    supportsArtists(media) && (
                                        <ArtistListEditor
                                            artists={artists}
                                            onChange={setArtists}
                                            disabled={submitting}
                                        />
                                    )}
                            </Fragment>
                        ))}

                        {isSong && mediaPublicId && (
                            <div>
                                <label
                                    htmlFor="metadata-content-rating"
                                    className="text-muted-foreground mb-1 block text-xs font-medium"
                                >
                                    {$vocabulary.CONTENT_RATING_LABEL}
                                </label>
                                <select
                                    id="metadata-content-rating"
                                    value={rating ?? initialRating}
                                    onChange={(e): void =>
                                        setRating(
                                            e.target.value as ContentRatingValue
                                        )
                                    }
                                    className="border-border bg-muted text-foreground-strong focus:ring-primary w-full rounded-lg border px-3 py-2.5 text-sm"
                                >
                                    {CONTENT_RATING_OPTIONS.map((option) => (
                                        <option
                                            key={option.value}
                                            value={option.value}
                                        >
                                            {$vocabulary[option.label]}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-muted-foreground mt-1 text-xs">
                                    {$vocabulary.CONTENT_RATING_REVIEW_HINT}
                                </p>
                            </div>
                        )}
                        {isSong && mediaPublicId && (
                            <LyricsCorrectionEditor
                                key={mediaPublicId}
                                mediaPublicId={mediaPublicId}
                            />
                        )}

                        {/* Comment */}
                        <div>
                            <label
                                htmlFor="metadata-comment"
                                className="text-muted-foreground mb-1 block text-xs font-medium tracking-wider uppercase"
                            >
                                {$vocabulary.EDIT_METADATA_COMMENT}
                            </label>
                            <textarea
                                id="metadata-comment"
                                value={comment}
                                onChange={(e): void =>
                                    setComment(e.target.value)
                                }
                                placeholder={
                                    $vocabulary.EDIT_METADATA_COMMENT_PLACEHOLDER
                                }
                                className="border-border bg-muted text-foreground-strong placeholder-subtle-foreground focus:border-primary focus:ring-primary w-full rounded-lg border p-3 text-sm transition outline-none focus:ring-1"
                                rows={2}
                            />
                        </div>
                    </div>
                )}

                {/* Error */}
                {error && (
                    <p className="text-destructive-soft mt-3 text-sm">
                        {error}
                    </p>
                )}

                {/* Footer */}
                {!submitted && (
                    <div className="mt-4 flex items-center justify-end gap-2">
                        <button
                            onClick={handleClose}
                            disabled={submitting}
                            className="border-border-strong text-foreground hover:border-border-strong hover:text-foreground-strong rounded-md border px-3 py-2 text-sm whitespace-nowrap transition disabled:opacity-50"
                        >
                            {$vocabulary.CANCEL}
                        </button>
                        <button
                            onClick={handleSubmit}
                            disabled={submitting || !hasChanges}
                            className="bg-primary-hover text-primary-foreground hover:bg-primary hover:text-primary-foreground flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold whitespace-nowrap transition disabled:cursor-not-allowed disabled:opacity-40"
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    {$vocabulary.METADATA_SUBMITTING}
                                </>
                            ) : (
                                $vocabulary.EDIT_METADATA_SUBMIT
                            )}
                        </button>
                    </div>
                )}
            </div>
        </div>,
        document.body
    );
}
