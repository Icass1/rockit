import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useLibraryOrganization } from "@rockit/ui/headless/useLibraryOrganization";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { ELibraryActiveType } from "@/models/enums/libraryActiveType";
import { useLibraryData } from "@/hooks/useLibraryData";
import { Http } from "@/lib/http";
import { userManager } from "@/lib/managers/userManager";
import LibraryScreen from "@/components/Library/LibraryScreen";

export default function LibraryPage() {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const session = useStore(userManager.sessionAtom);
    const organization = useLibraryOrganization(Http, session?.username);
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
    const savedSort = organization.state?.sort;
    const sortMode =
        savedSort === "asc" || savedSort === "desc" ? savedSort : "default";
    const [searchQuery, setSearchQuery] = useState("");
    const [activeType, setActiveType] = useState<ELibraryActiveType>(
        ELibraryActiveType.All
    );

    const {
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
                    loadError={error}
                    addedAtById={addedAtById}
                    albums={albums}
                    playlists={playlists}
                    songs={songs}
                    videos={videos}
                    stations={stations}
                    shared={shared}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    activeType={
                        organization.state
                            ? (filters.indexOf(
                                  organization.state.filter
                              ) as ELibraryActiveType)
                            : activeType
                    }
                    onTypeChange={(type) => {
                        if (organization.state)
                            void organization.save({ filter: filters[type] });
                        else setActiveType(type);
                    }}
                    organization={organization}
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
