"use client";

import type { JSX } from "react";
import { useStore } from "@nanostores/react";
import type { Vocabulary } from "@rockit/shared";
import { Heart, HeartOff } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function SongLikeAction({
    publicId,
    vocabulary,
}: {
    publicId: string;
    vocabulary: Vocabulary;
}): JSX.Element {
    const liked = useStore(rockIt.mediaManager.likedMediaAtom).includes(
        publicId
    );
    const Icon = liked ? HeartOff : Heart;
    return (
        <ContextMenuOption
            onClick={() => void rockIt.mediaManager.toggleLikeMedia(publicId)}
        >
            <Icon className="h-5 w-5" />
            {liked ? vocabulary.REMOVE_FROM_LIKED : vocabulary.LIKE}
        </ContextMenuOption>
    );
}
