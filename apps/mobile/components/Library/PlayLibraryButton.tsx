import { useStore } from "@nanostores/react";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { Pause, Shuffle } from "@rockit/ui/icons";
import { ActivityIndicator, Pressable, StyleSheet } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/lib/vocabulary";

/** Plays the whole library, or one folder with everything inside it. */
export default function PlayLibraryButton({ folderId }: { folderId?: string }) {
    const list = folderId ? "folder:" + folderId : "library";
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();
    const { libraryPlaybackManager, mediaPlayerManager, queueManager } = rockIt;
    const loading = useStore(libraryPlaybackManager.loadingAtom);
    const playingLibrary = useStore(queueManager.currentListAtom) === list;
    const playing = useStore(mediaPlayerManager.playingAtom);
    const canPause = playingLibrary && playing;
    const Icon = canPause ? Pause : Shuffle;

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={
                canPause ? vocabulary.PAUSE : vocabulary.LIBRARY_PLAY_ALL
            }
            accessibilityState={{ busy: loading, disabled: loading }}
            disabled={loading}
            onPress={() => {
                if (canPause) mediaPlayerManager.pause();
                else if (playingLibrary) mediaPlayerManager.play();
                else void libraryPlaybackManager.playAsync(list, folderId);
            }}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
            {loading ? (
                <ActivityIndicator size="small" color={styles.icon.color} />
            ) : (
                <Icon size={20} color={styles.icon.color} />
            )}
        </Pressable>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        button: {
            width: theme.layout.touchTarget,
            height: theme.layout.touchTarget,
            borderRadius: theme.radius.full,
            backgroundColor: theme.colors.primary,
            alignItems: "center",
            justifyContent: "center",
            marginRight: theme.spacing.lg,
        },
        pressed: { opacity: 0.8 },
        icon: { color: theme.colors["primary-foreground"] },
    });
