import type { ComponentPropsWithRef, JSX } from "react";

/** Compact pill-shaped search field. The placeholder is also its accessible name. */
export function SearchInput({
    className = "",
    ...props
}: Omit<ComponentPropsWithRef<"input">, "type">): JSX.Element {
    return (
        <input
            aria-label={props.placeholder}
            {...props}
            type="search"
            className={`bg-secondary focus-visible:outline-ring h-9 rounded-full bg-[url(/search-icon.png)] bg-[length:14px] bg-[position:12px_center] bg-no-repeat pr-3 pl-9 text-sm font-medium shadow focus-visible:outline-2 focus-visible:outline-offset-2 md:h-8 ${className}`}
        />
    );
}
