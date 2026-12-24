import { useLocalSearchParams } from "expo-router";
import LibraryContainer from "@/components/Library/LibraryContainer";

export default function LibraryFolderPage() {
    const { publicId } = useLocalSearchParams<{ publicId: string }>();
    return <LibraryContainer folderId={publicId} />;
}
