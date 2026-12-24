import type { JSX, ReactNode } from "react";
import { getUserInServer } from "@/lib/getUserInServer";
import { getInitialLibrary } from "@/lib/server/library";
import LibraryClient from "@/components/Library/LibraryClient";

/** Loads the library once for its own page and every folder page inside it. */
export default async function LibraryLayout({
    children,
}: {
    children: ReactNode;
}): Promise<JSX.Element> {
    if (!(await getUserInServer())) return <></>;
    return (
        <>
            <LibraryClient initialData={await getInitialLibrary()} />
            {children}
        </>
    );
}
