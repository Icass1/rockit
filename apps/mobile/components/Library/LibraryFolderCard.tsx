import type { LibraryFolderResponse } from "@rockit/shared";
import {
    LibraryFolderArtwork,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { rockIt } from "@/lib/rockit/rockIt";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { CollectionPlay } from "@/components/Media/Playback";

/** A folder among the other cards of the library, the same size as a cover. */
export default function LibraryFolderCard({
    folder,
}: {
    folder: LibraryFolderResponse;
}) {
    const styles = useThemedStyles(createStyles);
    const router = useTypedRouter();
    const library = useLibraryFoldersContext();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={folder.name}
            onPress={() => router.push(`/folder/${folder.publicId}`)}
            onLongPress={() => library?.showFolderMenu(folder)}
        >
            <View>
                <LibraryFolderArtwork
                    covers={library?.covers.get(folder.publicId) ?? []}
                    color={folder.color}
                />
                <CollectionPlay
                    id={"folder:" + folder.publicId}
                    name={folder.name}
                    onPlay={() =>
                        rockIt.libraryPlaybackManager.toggleFolder(
                            folder.publicId
                        )
                    }
                />
            </View>
            <Text style={styles.name} numberOfLines={2}>
                {folder.name}
            </Text>
        </Pressable>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        name: {
            marginTop: 6,
            paddingHorizontal: theme.spacing.xs,
            color: theme.colors.foreground,
            fontSize: theme.typography.body,
            fontWeight: "600",
            textAlign: "center",
        },
    });
