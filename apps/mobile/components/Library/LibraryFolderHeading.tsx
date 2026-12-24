import { Fragment } from "react";
import type { LibraryFolderResponse } from "@rockit/shared";
import {
    IconButton,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import { libraryFolderPath } from "@rockit/ui/headless/libraryFolderTree";
import { MoreHorizontal } from "@rockit/ui/icons";
import { StyleSheet, Text, View } from "react-native";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";

/** The path of the open folder, from the library down. */
export default function LibraryFolderHeading({
    folders,
    folderId,
}: {
    folders: readonly LibraryFolderResponse[];
    folderId: string;
}) {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const router = useTypedRouter();
    const { vocabulary } = useVocabulary();
    const library = useLibraryFoldersContext();
    const path = libraryFolderPath(folders, folderId);
    const open = path.at(-1);
    return (
        <View style={styles.row}>
            <View style={styles.path}>
                <Text
                    accessibilityRole="link"
                    style={styles.library}
                    onPress={() => router.navigate("/library")}
                >
                    {vocabulary.LIBRARY}
                </Text>
                {path.map((folder) => (
                    <Fragment key={folder.publicId}>
                        <Text aria-hidden style={styles.separator}>
                            /
                        </Text>
                        {folder === open ? (
                            <Text
                                accessibilityRole="header"
                                style={styles.folder}
                            >
                                {folder.name}
                            </Text>
                        ) : (
                            <Text
                                accessibilityRole="link"
                                style={styles.folder}
                                onPress={() =>
                                    router.navigate(
                                        `/folder/${folder.publicId}`
                                    )
                                }
                            >
                                {folder.name}
                            </Text>
                        )}
                    </Fragment>
                ))}
            </View>
            {open && (
                <IconButton
                    label={vocabulary.MORE_OPTIONS}
                    onPress={() => library?.showFolderMenu(open)}
                >
                    <MoreHorizontal size={20} color={theme.colors.foreground} />
                </IconButton>
            )}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        row: { flexDirection: "row", alignItems: "center" },
        path: {
            flex: 1,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "baseline",
            columnGap: theme.spacing.sm,
        },
        library: {
            color: theme.colors.foreground,
            fontSize: 24,
            fontWeight: "700",
        },
        separator: { color: theme.colors["muted-foreground"], fontSize: 24 },
        folder: {
            color: theme.colors.foreground,
            fontSize: 24,
            fontWeight: "300",
        },
    });
