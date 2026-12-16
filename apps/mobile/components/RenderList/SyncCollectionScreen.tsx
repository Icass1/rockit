import { useEffect, useMemo } from "react";
import { useStore } from "@nanostores/react";
import { isSong, SyncCollectionPager } from "@rockit/shared";
import { useDesignTheme } from "@rockit/ui";
import { useCollection, useSyncClient } from "@rockit/ui/headless/sync";
import { ActivityIndicator, View } from "react-native";
import RecommendationsList from "@/components/Recommendations/RecommendationsList";
import RenderList from "@/components/RenderList/RenderList";

/**
 * An album or playlist screen, read from the synced copy on this device. One
 * outside the user's library is subscribed while open, so the server sends
 * it the first time and keeps it current; it renders as soon as it is here.
 */
export default function SyncCollectionScreen({
    publicId,
    type,
}: {
    publicId: string;
    type: "album" | "playlist";
}) {
    const theme = useDesignTheme();
    const client = useSyncClient();
    const collection = useCollection(publicId);
    const pager = useMemo(
        () => new SyncCollectionPager(publicId, client),
        [client, publicId]
    );
    const state = useStore(pager.state);
    useEffect(() => {
        pager.start();
        return () => pager.dispose();
    }, [pager]);

    const summary = collection?.summary;
    if (!summary || summary.type !== type)
        return (
            <View
                style={{
                    flex: 1,
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: theme.legacy.bg,
                }}
            >
                <ActivityIndicator size="large" color={theme.legacy.accent} />
            </View>
        );

    const album = summary.type === "album";
    const seedSongPublicId = collection.media.find(isSong)?.publicId;
    return (
        <RenderList
            collection={summary}
            title={summary.name}
            imageUrl={summary.imageUrl}
            artists={album ? summary.artists : [summary.owner]}
            media={state.media}
            showMediaIndex={album}
            showMediaImage={!album}
            listPublicId={publicId}
            expandedByMediaId={state.expandedByMediaId}
            pager={pager}
            total={state.total}
            offset={state.offset}
            footer={
                seedSongPublicId ? (
                    <RecommendationsList seedSongPublicId={seedSongPublicId} />
                ) : undefined
            }
        />
    );
}
