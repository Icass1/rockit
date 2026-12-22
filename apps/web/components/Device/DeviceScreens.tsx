"use client";

import {
    useEffect,
    useLayoutEffect,
    useRef,
    type JSX,
    type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import type { SyncCollectionRow } from "@/dto";
import { EMediaType } from "@rockit/shared";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import { useOptionalSyncQuery } from "@rockit/ui/headless/sync";
import type { DeviceRoute } from "@/models/types/deviceRoute";
import { matchDeviceRoute } from "@/lib/device/deviceRoutes";
import LibraryClient from "@/components/Library/LibraryClient";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import SyncCollectionClient from "@/components/RenderList/SyncCollectionClient";
import SyncLikedClient from "@/components/RenderList/SyncLikedClient";

const APP_NAME = "RockIt!";

function screenOf(route: DeviceRoute): JSX.Element {
    switch (route.screen) {
        case "library":
            return <LibraryClient />;
        case "liked":
            return <SyncLikedClient />;
        case "album":
            return (
                <SyncCollectionClient
                    publicId={route.publicId}
                    type={EMediaType.Album}
                />
            );
        case "playlist":
            return (
                <SyncCollectionClient
                    publicId={route.publicId}
                    type={EMediaType.Playlist}
                />
            );
    }
}

/** The tab's name, which the server sets for the pages it renders. */
function DeviceTitle({ route }: { route: DeviceRoute }): null {
    const vocabulary = useVocabulary();
    const publicId = "publicId" in route ? route.publicId : null;
    const name = useOptionalSyncQuery(
        (reader) =>
            publicId === null
                ? null
                : (reader.get<SyncCollectionRow>(
                      SYNC_TABLES.collections,
                      publicId
                  )?.summary.name ?? null),
        [publicId],
        null
    );
    const title =
        route.screen === "liked" ? vocabulary.LIKED_SONGS : (name ?? APP_NAME);
    useEffect(() => {
        const previous = document.title;
        document.title = title;
        return () => {
            // A page from the server may have set its own by now.
            if (document.title === title) document.title = previous;
        };
    }, [title]);
    return null;
}

/** A new screen starts at the top; the scroll container outlives it. */
function useScrollToTop(pathname: string): void {
    const shown = useRef(pathname);
    useLayoutEffect(() => {
        // Scrolling forces a layout, which the first screen does not need.
        if (shown.current === pathname) return;
        shown.current = pathname;
        document.getElementById("main-scroll-container")?.scrollTo(0, 0);
    }, [pathname]);
}

/**
 * The page area. A signed-in user's device routes render here from the
 * address alone, whichever document or page they were reached from; anything
 * else is ``children``, the page Next.js rendered.
 */
export default function DeviceScreens({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const pathname = usePathname();
    const session = useSession();
    const route = session ? matchDeviceRoute(pathname) : null;
    useScrollToTop(pathname);
    if (!route) return <>{children}</>;
    return (
        <div key={pathname} className="contents">
            <DeviceTitle route={route} />
            {screenOf(route)}
        </div>
    );
}
