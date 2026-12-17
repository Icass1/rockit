"use client";

import type { JSX } from "react";
import { RockitLikeButton } from "@rockit/ui";
import { useIsLiked, useLikeCommands } from "@rockit/ui/headless/sync";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function LikeButton({
    mediaPublicId,
}: {
    mediaPublicId: string;
}): JSX.Element {
    const liked = useIsLiked(mediaPublicId);
    const likes = useLikeCommands();
    const vocabulary = useVocabulary();
    const session = useSession();
    return (
        <span
            className={session ? "contents" : "invisible"}
            aria-hidden={!session}
        >
            <RockitLikeButton
                key={mediaPublicId}
                liked={liked}
                label={liked ? vocabulary.PIP_UNLIKE : vocabulary.PIP_LIKE}
                onPress={() => likes.toggle(mediaPublicId, liked)}
            />
        </span>
    );
}
