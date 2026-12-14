"use client";

import { useEffect, useRef, type JSX } from "react";
import { Plus, X } from "lucide-react";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface ArtistListEditorProps {
    artists: string[];
    onChange: (artists: string[]) => void;
    disabled?: boolean;
}

/** Edits an ordered list of artist names, one input per artist. */
export function ArtistListEditor({
    artists,
    onChange,
    disabled = false,
}: ArtistListEditorProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
    const pendingFocus = useRef<number | null>(null);

    // Move focus once the added or remaining input has rendered.
    useEffect(() => {
        if (pendingFocus.current === null) return;
        inputRefs.current[pendingFocus.current]?.focus();
        pendingFocus.current = null;
    });

    const updateArtist = (index: number, name: string): void => {
        onChange(artists.map((artist, i) => (i === index ? name : artist)));
    };

    const addArtist = (): void => {
        onChange([...artists, ""]);
        pendingFocus.current = artists.length;
    };

    const removeArtist = (index: number): void => {
        const next = artists.filter((_, i) => i !== index);
        onChange(next.length > 0 ? next : [""]);
        pendingFocus.current = Math.max(0, Math.min(index, next.length - 1));
    };

    return (
        <fieldset>
            <legend className="text-muted-foreground mb-1 block text-xs font-medium tracking-wider uppercase">
                {$vocabulary.EDIT_METADATA_FIELD_ARTIST}
            </legend>
            <div className="space-y-2">
                {artists.map((artist, index) => (
                    <div key={index} className="flex items-center gap-2">
                        <Input
                            ref={(element): void => {
                                inputRefs.current[index] = element;
                            }}
                            id={`metadata-artist-${index}`}
                            aria-label={`${$vocabulary.EDIT_METADATA_FIELD_ARTIST} ${index + 1}`}
                            value={artist}
                            disabled={disabled}
                            onChange={(e): void =>
                                updateArtist(index, e.target.value)
                            }
                            onKeyDown={(e): void => {
                                if (e.key !== "Enter") return;
                                e.preventDefault();
                                if (artist.trim()) addArtist();
                            }}
                        />
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={(): void => removeArtist(index)}
                            disabled={
                                disabled ||
                                (artists.length === 1 && !artist.trim())
                            }
                            aria-label={`${$vocabulary.EDIT_METADATA_REMOVE_ARTIST} ${index + 1}`}
                            title={$vocabulary.EDIT_METADATA_REMOVE_ARTIST}
                        >
                            <X className="h-4 w-4" aria-hidden="true" />
                        </Button>
                    </div>
                ))}
            </div>
            <Button
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={addArtist}
                disabled={disabled}
            >
                <Plus className="h-4 w-4" aria-hidden="true" />
                {$vocabulary.EDIT_METADATA_ADD_ARTIST}
            </Button>
        </fieldset>
    );
}
