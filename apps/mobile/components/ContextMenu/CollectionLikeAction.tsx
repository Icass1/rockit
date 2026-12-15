import { useStore } from "@nanostores/react";
import { useDesignTheme } from "@rockit/ui";
import { useCollectionLikes } from "@rockit/ui/headless/useCollectionLikes";
import { Heart, HeartOff } from "@rockit/ui/icons";
import { ActivityIndicator, Pressable, Text } from "react-native";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";

export default function CollectionLikeAction({
    publicId,
}: {
    publicId: string;
}) {
    const theme = useDesignTheme();
    const { vocabulary } = useVocabulary();
    const session = useStore(rockIt.userManager.sessionAtom);
    const resource = useCollectionLikes(
        Http,
        publicId,
        session?.username ?? "",
        () => rockIt.userManager.sessionAtom.get() === session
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
        const run = () => {
            if (resource.error) {
                void resource.refresh();
                return;
            }
            void resource
                .setLiked(liked)
                .catch(() => {
                    if (rockIt.userManager.sessionAtom.get() === session)
                        toasterManager.notifyError(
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
            <Pressable
                key={String(liked)}
                accessibilityRole="button"
                accessibilityLabel={label}
                disabled={resource.loading || resource.busy}
                style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingVertical: theme.spacing.lg,
                    paddingHorizontal: theme.spacing.xl,
                    gap: theme.spacing.lg,
                    opacity: resource.loading || resource.busy ? 0.5 : 1,
                }}
                onPress={run}
            >
                {resource.loading || resource.busy ? (
                    <ActivityIndicator color={theme.colors.primary} />
                ) : (
                    <Icon size={20} color={theme.colors.foreground} />
                )}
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
