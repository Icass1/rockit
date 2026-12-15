import type { JSX, ReactNode } from "react";
import type { SyncMediaRow } from "@/dto";
import { Artwork } from "@/components/Artwork";

function duration(ms: number | null | undefined): string {
    if (!ms) return "";
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function TrackRow({
    row,
    index,
    actions,
}: {
    row: SyncMediaRow;
    index: number;
    /** Buttons shown at the end of the row. */
    actions?: ReactNode;
}): JSX.Element {
    const media = row.media;
    const artists =
        "artists" in media ? media.artists.map((a) => a.name).join(", ") : "";
    const length = "duration_ms" in media ? duration(media.duration_ms) : "";
    return (
        <li className="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-neutral-900">
            <span className="w-6 text-right text-xs text-neutral-500 tabular-nums">
                {index}
            </span>
            <Artwork src={media.imageUrl} className="h-10 w-10" />
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm">{media.name}</span>
                <span className="truncate text-xs text-neutral-500">
                    {artists}
                </span>
            </span>
            <span className="text-xs text-neutral-500 tabular-nums">
                {length}
            </span>
            {actions && (
                <span className="flex shrink-0 items-center gap-1">
                    {actions}
                </span>
            )}
        </li>
    );
}
