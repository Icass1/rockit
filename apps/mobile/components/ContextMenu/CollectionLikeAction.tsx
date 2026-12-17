import { useStore } from "@nanostores/react";
import { useDesignTheme } from "@rockit/ui";
import {
    useCollectionLikeState,
    useLikeCommands,
} from "@rockit/ui/headless/sync";
import { Heart, HeartOff } from "@rockit/ui/icons";
import { Pressable, Text } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { featuredSongIds } from "@/lib/sync/likeQueries";
import { useVocabulary } from "@/lib/vocabulary";

/**
 * Like or unlike every song of an album or playlist, from the synced copy.
 * One outside the library is subscribed while the menu shows it; a featured
 * list's songs come from a remote query.
 */
export default function CollectionLikeAction({
    publicId,
}: {
    publicId: string;
}) {
    const theme = useDesignTheme();
    const { vocabulary } = useVocabulary();
    const session = useStore(rockIt.userManager.sessionAtom);
    const state = useCollectionLikeState(publicId, true, featuredSongIds);
    const likes = useLikeCommands();
    if (!session || !state || state.ids.length === 0) return null;
    const actions = [
        ...(!state.allLiked ? [true] : []),
        ...(state.anyLiked ? [false] : []),
    ];

    return actions.map((liked) => {
        const label = liked
            ? vocabulary.COLLECTION_LIKE_ALL
            : vocabulary.COLLECTION_UNLIKE_ALL;
        const Icon = liked ? Heart : HeartOff;
        return (
            <Pressable
                key={String(liked)}
                accessibilityRole="button"
                accessibilityLabel={label}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: theme.spacing.lg,
                    paddingHorizontal: theme.spacing.xl,
                    gap: theme.spacing.lg,
                }}
                onPress={() =>
                    liked ? likes.like(state.ids) : likes.unlike(state.ids)
                }
            >
                <Icon size={20} color={theme.colors.foreground} />
                <Text
                    selectable={false}
                    style={{
                        flex: 1,
                        color: theme.colors.foreground,
                        fontSize: theme.typography.label,
                    }}
                >
                    {label}
                </Text>
            </Pressable>
        );
    });
}
