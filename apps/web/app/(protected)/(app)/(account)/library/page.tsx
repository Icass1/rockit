import { JSX } from "react";
import { SNAPSHOT_META_NAME } from "@rockit/platform-browser/offline/documentSnapshots";
import { getUserInServer } from "@/lib/getUserInServer";
import { getInitialLibrary, getLibrarySnapshot } from "@/lib/server/library";
import { isDocumentRequest, isSnapshotRequest } from "@/lib/server/snapshot";
import LibraryClient from "@/components/Library/LibraryClient";

/**
 * The library renders from the device's synced copy. The server sends the first
 * view of it too, so the page has content before that copy is read.
 */
export default async function LibraryPage(): Promise<JSX.Element> {
    const user = await getUserInServer();
    if (!user) return <></>;
    if (await isSnapshotRequest()) {
        const library = await getLibrarySnapshot();
        return (
            <>
                {library && user !== "offline" && (
                    <meta name={SNAPSHOT_META_NAME} content="ready" />
                )}
                <LibraryClient initial={library} />
            </>
        );
    }
    // Inside the app the synced copy is already there: nothing to wait for.
    const library = (await isDocumentRequest())
        ? await getInitialLibrary()
        : null;
    return <LibraryClient initial={library} />;
}
