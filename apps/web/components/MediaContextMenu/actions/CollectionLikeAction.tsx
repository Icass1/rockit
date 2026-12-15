"use client";

import type { JSX } from "react";
import { useStore } from "@nanostores/react";
import { useCollectionLikes } from "@rockit/ui/headless/useCollectionLikes";
import { Heart, HeartOff } from "lucide-react";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import type { ActionComponentProps } from "@/components/MediaContextMenu/actions/ActionProps";
import { useContextMenu } from "@/components/ui/ContextMenu/context";

export default function CollectionLikeAction({
    media,
    vocabulary,
}: ActionComponentProps): JSX.Element[] | null {
    const { _contextMenuOpen } = useContextMenu();
    const session = useStore(rockIt.userManager.sessionAtom);
    const resource = useCollectionLikes(
        Http,
        media.publicId ?? "",
        session?.username ?? "",
        () => rockIt.userManager.sessionAtom.get() === session,
        !!_contextMenuOpen && !!media.publicId
    );
    if (!session || resource.data?.ids.length === 0) return null;
    const actions = [
        ...(!resource.data?.allLiked ? [true] : []),
        ...(resource.data?.anyLiked ? [false] : []),
    ];

    return actions.map((liked) => {
        const label = resource.error
            ? vocabulary.RETRY
            : liked
              ? vocabulary.COLLECTION_LIKE_ALL
              : vocabulary.COLLECTION_UNLIKE_ALL;
        const Icon = liked ? Heart : HeartOff;
        const run = (): void => {
            if (resource.error) {
                void resource.refresh();
                return;
            }
            void resource
                .setLiked(liked)
                .catch(() => {
                    if (rockIt.userManager.sessionAtom.get() === session)
                        rockIt.notificationManager.notifyError(
                            liked
                                ? vocabulary.ERROR_LIKING_MEDIA
                                : vocabulary.ERROR_UNLIKING_MEDIA
                        );
                })
                .finally(() => {
                    if (rockIt.userManager.sessionAtom.get() === session)
                        void rockIt.mediaManager.fetchLikedMedia();
                });
        };
        return (
            <button
                key={String(liked)}
                type="button"
                role="menuitem"
                disabled={resource.loading || resource.busy}
                className="hover:bg-hover flex w-full items-center gap-3 rounded px-3 py-2 text-left select-none disabled:opacity-50"
                onClick={run}
            >
                <Icon className="h-5 w-5" />
                {label}
            </button>
        );
    });
}
