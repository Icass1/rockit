import { JSX } from "react";
import { getRequestVocabulary } from "@/lib/server/vocabulary";
import SyncLikedClient from "@/components/RenderList/SyncLikedClient";

export async function generateMetadata(): Promise<{ title: string }> {
    const { vocabulary } = await getRequestVocabulary();
    return { title: vocabulary.LIKED_SONGS };
}

/** The liked songs come from the synced copy; the server sends only the frame. */
export default function LikedPage(): JSX.Element {
    return <SyncLikedClient />;
}
