import type { JSX } from "react";
import { CollectionClient } from "@/components/CollectionClient";

export default async function PlaylistPage({
    params,
}: {
    params: Promise<{ publicId: string }>;
}): Promise<JSX.Element> {
    const { publicId } = await params;
    return <CollectionClient publicId={publicId} kind="playlist" />;
}
