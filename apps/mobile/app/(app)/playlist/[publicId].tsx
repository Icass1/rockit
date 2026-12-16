import { useLocalSearchParams } from "expo-router";
import SyncCollectionScreen from "@/components/RenderList/SyncCollectionScreen";

export default function CollectionPage() {
    const { publicId } = useLocalSearchParams<{ publicId: string }>();
    return (
        <SyncCollectionScreen
            key={publicId}
            publicId={publicId}
            type="playlist"
        />
    );
}
