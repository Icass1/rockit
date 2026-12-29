import { useState, type JSX } from "react";
import { Input } from "@/components/ui/Input";

function parseColor(text: string): string | undefined {
    const value = text.trim();
    if (/^#?[a-f\d]{6}$/i.test(value)) return "#" + value.slice(-6);
    const match =
        /^(?:rgb\()?\s*(\d{1,3})[, ]+\s*(\d{1,3})[, ]+\s*(\d{1,3})\s*\)?$/i.exec(
            value
        );
    if (!match) return;
    const channels = match.slice(1).map(Number);
    if (channels.every((c) => c <= 255))
        return (
            "#" + channels.map((c) => c.toString(16).padStart(2, "0")).join("")
        );
    return undefined;
}

export function ColorInput({
    label,
    value,
    onChange,
}: {
    label: string;
    value: string;
    onChange: (color: string) => void;
}): JSX.Element {
    const [draft, setDraft] = useState<string>();
    const invalid = draft !== undefined && !parseColor(draft);
    return (
        <div className="flex items-center gap-2">
            <input
                type="color"
                aria-label={label}
                value={value}
                className="size-11 shrink-0 cursor-pointer bg-transparent"
                onChange={(event) => {
                    setDraft(undefined);
                    onChange(event.target.value);
                }}
            />
            <Input
                aria-label={label}
                value={draft ?? value}
                placeholder={label}
                aria-invalid={invalid}
                ref={(node) => {
                    node?.setCustomValidity(invalid ? label : "");
                }}
                onBlur={() => {
                    if (!invalid) setDraft(undefined);
                }}
                onChange={(event) => {
                    const text = event.target.value;
                    setDraft(text);
                    const color = parseColor(text);
                    if (color) onChange(color);
                }}
            />
        </div>
    );
}

export function ColorSlider({
    label,
    value,
    max,
    onChange,
    unit,
}: {
    label: string;
    value: number;
    max: number;
    onChange: (value: number) => void;
    unit: string;
}): JSX.Element {
    return (
        <label className="flex items-center gap-2 text-sm">
            {label}
            <input
                className="accent-primary min-w-0 flex-1"
                type="range"
                min={0}
                max={max}
                value={value}
                onChange={(event) => onChange(Number(event.target.value))}
            />
            <span className="w-11 text-right tabular-nums">
                {value}
                {unit}
            </span>
        </label>
    );
}
