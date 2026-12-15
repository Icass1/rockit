import type { InputHTMLAttributes, JSX } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
    secret?: boolean;
};

/** The lab's only text field; feature components never render a raw input. */
export function TextInput({ secret, className, ...props }: Props): JSX.Element {
    return (
        <input
            {...props}
            type={secret ? "password" : "text"}
            className={`w-full rounded-md border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm outline-none focus-visible:border-pink-500 focus-visible:ring-2 focus-visible:ring-pink-500/40 ${className ?? ""}`}
        />
    );
}
