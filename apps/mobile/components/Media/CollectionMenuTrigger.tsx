import { useEffect, useState, type ReactNode } from "react";
import { useStore } from "@nanostores/react";
import {
    getRockitListName,
    isFeaturedCollectionId,
    type SyncCollectionRow,
} from "@rockit/shared";
import { SYNC_TABLES } from "@rockit/shared/lib/sync/domain/tables/syncTableNames";
import { useSyncQuery } from "@rockit/ui/headless/sync";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import MediaPressableWrapper from "@/components/Media/MediaPressableWrapper";

/**
 * A shelf card's menu. An album or playlist on this device opens from the
 * synced copy; anything else (Rockit lists, catalog albums not synced yet)
 * resolves its metadata only when the menu is requested.
 */
export default function CollectionMenuTrigger({
    publicId,
    children,
}: {
    publicId: string;
    children: (open: () => void) => ReactNode;
}) {
    const { vocabulary, lang } = useVocabulary();
    const session = useStore(rockIt.userManager.sessionAtom);
    const [requested, setRequested] = useState(false);
    const synced = useSyncQuery(
        (reader) =>
            reader.get<SyncCollectionRow>(SYNC_TABLES.collections, publicId)
                ?.summary ?? null,
        [publicId]
    );
    const resource = useAsyncResource(
        async () => {
            const response = await Http.getCollectionItems(publicId, 0, 1);
            if (rockIt.userManager.sessionAtom.get() !== session)
                throw new Error("Obsolete collection menu");
            if (!response.isOk()) throw new Error(response.message);
            return isFeaturedCollectionId(publicId)
                ? {
                      ...response.result.collection,
                      name: getRockitListName(publicId, vocabulary),
                  }
                : response.result.collection;
        },
        `${session?.username}:${publicId}:${lang}`,
        requested && !synced
    );
    useEffect(() => {
        if (resource.error) toasterManager.notifyError(vocabulary.ERROR);
    }, [resource.error, vocabulary.ERROR]);
    const media = synced ?? resource.data;
    return media ? (
        <MediaPressableWrapper
            media={media}
            allMedia={[]}
            openInitially={requested}
            renderTrigger={children}
        >
            {null}
        </MediaPressableWrapper>
    ) : (
        <>
            {children(() => {
                setRequested(true);
                if (resource.error) void resource.refresh();
            })}
        </>
    );
}
