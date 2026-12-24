import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useLibraryFolders } from "@rockit/ui/headless/useLibraryFolders";
import { useLibraryPreferences } from "@rockit/ui/headless/useLibraryPreferences";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { ELibraryActiveType } from "@/models/enums/libraryActiveType";
import { useLibraryData } from "@/hooks/useLibraryData";
import { Http } from "@/lib/http";
import { userManager } from "@/lib/managers/userManager";
import LibraryScreen from "@/components/Library/LibraryScreen";

/** The library, or one of its folders. */
export default function LibraryContainer({
    folderId = null,
}: {
    folderId?: string | null;
}) {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const session = useStore(userManager.sessionAtom);
    const { preferences, update } = useLibraryPreferences(session, (value) =>
        userManager.setLibraryPreferencesAsync(value)
    );
    const filters = [
        "playlists",
        "songs",
        "albums",
        "all",
        "videos",
        "stations",
        "shared",
        "offline",
    ] as const;
    const sortMode =
        preferences.sort === "asc" || preferences.sort === "desc"
            ? preferences.sort
            : "default";
    // Each folder starts without a search.
    const [search, setSearch] = useState({ folderId, query: "" });
    const searchQuery = search.folderId === folderId ? search.query : "";
    const activeFilter =
        folderId &&
        (preferences.filter === "shared" || preferences.filter === "offline")
            ? "all"
            : preferences.filter;

    const {
        library,
        albums,
        playlists,
        songs,
        videos,
        stations,
        shared,
        addedAtById,
        loading,
        error,
    } = useLibraryData();
    const folders = useLibraryFolders(Http, library);

    if (loading) {
        return (
            <View style={styles.container}>
                <View style={styles.centerContainer}>
                    <ActivityIndicator
                        size="large"
                        color={theme.legacy.accent}
                    />
                </View>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <View style={{ flex: 1 }}>
                <LibraryScreen
                    key={folderId}
                    folderId={folderId}
                    loadError={error}
                    addedAtById={addedAtById}
                    albums={albums}
                    playlists={playlists}
                    songs={songs}
                    videos={videos}
                    stations={stations}
                    shared={shared}
                    searchQuery={searchQuery}
                    onSearchChange={(query) => setSearch({ folderId, query })}
                    activeType={
                        filters.indexOf(activeFilter) as ELibraryActiveType
                    }
                    onTypeChange={(type) => update({ filter: filters[type] })}
                    view={preferences.view}
                    onPreferencesChange={update}
                    folders={folders}
                    sortMode={sortMode}
                />
            </View>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: theme.legacy.bg,
        },
        centerContainer: {
            flex: 1,
            backgroundColor: theme.legacy.bg,
            justifyContent: "center",
            alignItems: "center",
        },
        errorText: {
            color: theme.legacy.accent,
            fontSize: theme.typography.label,
        },
    });
