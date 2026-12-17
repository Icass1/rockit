"use client";

import type { JSX } from "react";
import { useStore } from "@nanostores/react";
import {
    useCollectionLikeState,
    useLikeCommands,
} from "@rockit/ui/headless/sync";
import { Heart, HeartOff } from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import { featuredSongIds } from "@/lib/runtime/likeQueries";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import { useContextMenu } from "@/components/ui/ContextMenu/context";

/**
 * Like or unlike every song of an album or playlist, from the synced copy.
 * One outside the library is subscribed while the menu is open; a featured
 * list's songs come from a remote query.
 */
export default function CollectionLikeAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element[] | null {
    const { _contextMenuOpen } = useContextMenu();
    const session = useStore(rockIt.userManager.sessionAtom);
    const state = useCollectionLikeState(
        media.publicId ?? "",
        !!_contextMenuOpen && !!media.publicId,
        featuredSongIds
    );
    const likes = useLikeCommands();
    if (!session || !state || state.ids.length === 0) return null;
    const actions = [
        ...(!state.allLiked ? [true] : []),
        ...(state.anyLiked ? [false] : []),
    ];

    return actions.map((liked) => {
        const Icon = liked ? Heart : HeartOff;
        return (
            <button
                key={String(liked)}
                type="button"
                role="menuitem"
                className="hover:bg-hover flex w-full items-center gap-3 rounded px-3 py-2 text-left select-none"
                onClick={() =>
                    liked ? likes.like(state.ids) : likes.unlike(state.ids)
                }
            >
                <Icon className="h-5 w-5" />
                {liked
                    ? vocabulary.COLLECTION_LIKE_ALL
                    : vocabulary.COLLECTION_UNLIKE_ALL}
            </button>
        );
    });
}
