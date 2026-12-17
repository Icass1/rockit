"use client";

import type { JSX } from "react";
import type { Vocabulary } from "@rockit/shared";
import { useIsLiked, useLikeCommands } from "@rockit/ui/headless/sync";
import { Heart, HeartOff } from "lucide-react";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";

export default function SongLikeAction({
    publicId,
    vocabulary,
}: {
    publicId: string;
    vocabulary: Vocabulary;
}): JSX.Element {
    const liked = useIsLiked(publicId);
    const likes = useLikeCommands();
    const Icon = liked ? HeartOff : Heart;
    return (
        <ContextMenuOption onClick={() => likes.toggle(publicId, liked)}>
            <Icon className="h-5 w-5" />
            {liked ? vocabulary.REMOVE_FROM_LIKED : vocabulary.LIKE}
        </ContextMenuOption>
    );
}
