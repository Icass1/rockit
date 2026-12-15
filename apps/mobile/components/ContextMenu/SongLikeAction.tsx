import { useStore } from "@nanostores/react";
import { useDesignTheme } from "@rockit/ui";
import { Heart, HeartOff } from "@rockit/ui/icons";
import { Pressable, Text } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";

export default function SongLikeAction({ publicId }: { publicId: string }) {
    const { vocabulary } = useVocabulary();
    const theme = useDesignTheme();
    const session = useStore(rockIt.userManager.sessionAtom);
    const liked = useStore(rockIt.mediaManager.likedMediaAtom).includes(
        publicId
    );
    if (!session) return null;
    const label = liked ? vocabulary.REMOVE_FROM_LIKED : vocabulary.LIKE;
    const Icon = liked ? HeartOff : Heart;
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: theme.spacing.lg,
                paddingHorizontal: theme.spacing.xl,
                gap: theme.spacing.lg,
            }}
            onPress={() => void rockIt.mediaManager.toggleLikeMedia(publicId)}
        >
            <Icon size={20} color={theme.colors.foreground} />
            <Text
                selectable={false}
                style={{
                    color: theme.colors.foreground,
                    fontSize: theme.typography.label,
                }}
            >
                {label}
            </Text>
        </Pressable>
    );
}
