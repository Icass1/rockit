import type { JSX } from "react";

export function Artwork({
    src,
    className,
}: {
    src: string;
    className?: string;
}): JSX.Element {
    return src ? (
        // Plain img: artwork comes from object storage hosts the lab does not configure.
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={src}
            alt=""
            loading="lazy"
            className={`aspect-square rounded-md bg-neutral-800 object-cover ${className ?? ""}`}
        />
    ) : (
        <div
            aria-hidden
            className={`aspect-square rounded-md bg-neutral-800 ${className ?? ""}`}
        />
    );
}
