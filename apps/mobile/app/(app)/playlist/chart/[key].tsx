import { useMemo } from "react";
import {
    chartPlaylistReference,
    featuredCollectionSeed,
    SpotifyChartKeySchema,
} from "@rockit/shared";
import { Redirect, useLocalSearchParams } from "expo-router";
import { useVocabulary } from "@/lib/vocabulary";
import CollectionScreen from "@/components/RenderList/CollectionScreen";

export default function ChartPage() {
    const result = SpotifyChartKeySchema.safeParse(useLocalSearchParams().key);
    const { vocabulary } = useVocabulary();
    const key = result.data;
    const initial = useMemo(
        () =>
            key
                ? featuredCollectionSeed(
                      chartPlaylistReference(key, vocabulary)
                  )
                : undefined,
        [key, vocabulary]
    );
    if (!key) return <Redirect href="/" />;
    return (
        <CollectionScreen
            publicId={"chart/" + key}
            initial={initial}
            featuredKind={key}
        />
    );
}
