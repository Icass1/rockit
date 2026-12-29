import { useState, type JSX } from "react";
import { libraryFolderColors } from "@rockit/ui";
import { Palette } from "lucide-react";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { ColorInput, ColorSlider } from "@/components/ui/ColorInput";

export default function FolderColorPicker({
    value,
    onChange,
}: {
    value: string | null;
    onChange: (value: string) => void;
}): JSX.Element {
    const v = useVocabulary();
    const [first, middle, last, angle] = (
        value ?? libraryFolderColors[0]
    ).split(":");
    const [expanded, setExpanded] = useState(
        !!value && !libraryFolderColors.some((c) => c === value)
    );
    const [index, setIndex] = useState(0);
    const stops = middle ? [first, middle, last] : [first];
    const current = stops[index] ?? first;
    const opacity = current.length === 9 ? parseInt(current.slice(7), 16) : 255;
    const update = (color: string): void =>
        onChange(
            stops.map((stop, i) => (i === index ? color : stop)).join(":") +
                (middle ? ":" + angle : "")
        );
    return (
        <div
            role="group"
            aria-label={v.LIBRARY_FOLDER_COLOR}
            className="flex flex-col gap-3"
        >
            <div className="flex flex-wrap gap-2">
                {libraryFolderColors.map((option, i) => (
                    <button
                        type="button"
                        key={option}
                        aria-label={v.LIBRARY_FOLDER_COLOR + " " + (i + 1)}
                        aria-pressed={!expanded && first === option}
                        className="ring-foreground ring-offset-popover size-7 rounded-full ring-offset-2 aria-pressed:ring-2"
                        style={{ backgroundColor: option }}
                        onClick={() => {
                            setIndex(0);
                            setExpanded(false);
                            onChange(option);
                        }}
                    />
                ))}
                <button
                    type="button"
                    title={v.LIBRARY_CUSTOM_COLOR}
                    aria-label={v.LIBRARY_CUSTOM_COLOR}
                    aria-expanded={expanded}
                    className="bg-muted aria-expanded:text-primary grid size-7 place-items-center rounded-full"
                    onClick={() => setExpanded(!expanded)}
                >
                    <Palette size={18} />
                </button>
            </div>
            {expanded && (
                <>
                    <button
                        type="button"
                        aria-pressed={!!middle}
                        className="aria-pressed:text-primary flex items-center justify-between gap-3 text-sm"
                        onClick={() => {
                            setIndex(0);
                            onChange(
                                middle
                                    ? current
                                    : [
                                          first,
                                          libraryFolderColors[2],
                                          first,
                                          90,
                                      ].join(":")
                            );
                        }}
                    >
                        {v.LIBRARY_GRADIENT}
                        <span
                            className="h-6 flex-1 rounded-full"
                            style={{
                                background: middle
                                    ? "linear-gradient(" +
                                      angle +
                                      "deg," +
                                      stops.join(",") +
                                      ")"
                                    : first,
                            }}
                        />
                        {middle ? "−" : "+"}
                    </button>
                    {middle && (
                        <div className="flex gap-2">
                            {stops.map((stop, i) => (
                                <button
                                    type="button"
                                    key={i}
                                    aria-label={
                                        v.LIBRARY_GRADIENT + " " + (i + 1)
                                    }
                                    aria-pressed={i === index}
                                    className="ring-foreground ring-offset-popover h-8 flex-1 rounded-lg ring-offset-2 aria-pressed:ring-2"
                                    style={{ backgroundColor: stop }}
                                    onClick={() => setIndex(i)}
                                />
                            ))}
                        </div>
                    )}
                    <ColorInput
                        key={index}
                        label={v.LIBRARY_COLOR_FORMAT}
                        value={current.slice(0, 7)}
                        onChange={(hex) => update(hex + current.slice(7))}
                    />
                    <ColorSlider
                        label={v.LIBRARY_OPACITY}
                        value={Math.round((opacity * 100) / 255)}
                        unit="%"
                        max={100}
                        onChange={(pct) =>
                            update(
                                current.slice(0, 7) +
                                    (pct === 100
                                        ? ""
                                        : Math.round((pct * 255) / 100)
                                              .toString(16)
                                              .padStart(2, "0"))
                            )
                        }
                    />
                    {middle && (
                        <ColorSlider
                            label={v.LIBRARY_ANGLE}
                            value={Number(angle)}
                            max={359}
                            unit="°"
                            onChange={(deg) =>
                                onChange([...stops, deg].join(":"))
                            }
                        />
                    )}
                </>
            )}
        </div>
    );
}
