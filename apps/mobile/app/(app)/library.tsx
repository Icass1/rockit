import { useMemo, useState } from "react";
import type {
    BasePlaylistWithoutMediasResponse,
    FilterMode,
} from "@rockit/shared";
import type { SyncLibraryItems } from "@rockit/shared/models/interfaces/syncLibrary";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useLibrary } from "@rockit/ui/headless/sync";
import { StyleSheet, View } from "react-native";
import { ELibraryActiveType } from "@/models/enums/libraryActiveType";
import LibraryScreen from "@/components/Library/LibraryScreen";

const NO_SHARED: BasePlaylistWithoutMediasResponse[] = [];

/** When each library item was added, keyed ``type:publicId``. */
function addedAtOf(library: SyncLibraryItems): ReadonlyMap<string, number> {
    const dates = new Map<string, number>();
    for (const { item, addedAt } of [
        ...library.albums,
        ...library.playlists,
        ...library.songs,
        ...library.videos,
        ...library.stations,
    ]) {
        const timestamp = Date.parse(addedAt);
        if (Number.isFinite(timestamp))
            dates.set(`${item.type}:${item.publicId}`, timestamp);
    }
    return dates;
}

/** The library from the synced copy on this device. */
export default function LibraryPage() {
    const styles = useThemedStyles(createStyles);
    const [sortMode] = useState<FilterMode>("default");
    const [searchQuery, setSearchQuery] = useState("");
    const [activeType, setActiveType] = useState<ELibraryActiveType>(
        ELibraryActiveType.All
    );
    const library = useLibrary();
    const items = useMemo(
        () => ({
            albums: library.albums.map((entry) => entry.item),
            playlists: library.playlists.map((entry) => entry.item),
            songs: library.songs.map((entry) => entry.item),
            videos: library.videos.map((entry) => entry.item),
            stations: library.stations.map((entry) => entry.item),
            addedAtById: addedAtOf(library),
        }),
        [library]
    );

    return (
        <View style={styles.container}>
            <View style={{ flex: 1 }}>
                <LibraryScreen
                    addedAtById={items.addedAtById}
                    albums={items.albums}
                    playlists={items.playlists}
                    songs={items.songs}
                    videos={items.videos}
                    stations={items.stations}
                    shared={NO_SHARED}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    activeType={activeType}
                    onTypeChange={setActiveType}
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
    });
