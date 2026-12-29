"use client";

import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { usePathname } from "next/navigation";
import { useStore } from "@nanostores/react";
import { EEvent, type IMediaRemovedFromLibraryEvent } from "@rockit/shared";
import { useLibraryFolders } from "@rockit/ui/headless/useLibraryFolders";
import { useLibraryPreferences } from "@rockit/ui/headless/useLibraryPreferences";
import { AnimatePresence, motion } from "framer-motion";
import { Download, LoaderCircle } from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import type { ILibraryInitialData } from "@/models/interfaces/library";
import { Http } from "@/lib/api/browser";
import { rockIt } from "@/lib/rockit/rockIt";
import { downloadMediaAsZip } from "@/lib/services/downloadZip";
import { libraryFoldersTab } from "@/lib/stores/libraryFoldersTab";
import { networkStatus } from "@/lib/stores/networkStatus";
import { cycleEnum } from "@/lib/utils/cycleEnum";
import { libraryFolderContents } from "@/lib/utils/libraryFolderContents";
import { libraryFolderIdFromPath } from "@/lib/utils/libraryFolderUrl";
import DropOverlay from "@/components/DropOverlay/DropOverlay";
import { useLibraryData } from "@/components/Library/hooks/useLibraryData";
import { useLibraryView } from "@/components/Library/hooks/useLibraryView";
import { useOfflineLibrary } from "@/components/Library/hooks/useOfflineLibrary";
import { LibraryDragDropProvider } from "@/components/Library/LibraryDragDrop";
import { LibraryFeatured } from "@/components/Library/LibraryFeatured";
import {
    LibraryFoldersProvider,
    useLibraryFoldersContext,
} from "@/components/Library/LibraryFoldersContext";
import { LibraryHeading } from "@/components/Library/LibraryHeading";
import { LibraryLists } from "@/components/Library/LibraryLists";
import {
    isZippable,
    LibrarySelectionProvider,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import { LibraryToolbar } from "@/components/Library/LibraryToolbar";
import SelectionActions from "@/components/Library/SelectionActions";
import UploadModal from "@/components/Library/UploadModal";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

function LibrarySelectionBar(): JSX.Element {
    const { selectionMode, selectedMedia, selectedFolders, clearSelection } =
        useLibrarySelection();
    const library = useLibraryFoldersContext();
    const count = selectedMedia.length + selectedFolders.length;
    const items = useMemo(
        () => [
            ...new Map(
                [
                    ...selectedMedia,
                    ...selectedFolders.flatMap(
                        (id) => library?.contents(id) ?? []
                    ),
                ].map((item) => [item.publicId, item])
            ).values(),
        ],
        [library, selectedFolders, selectedMedia]
    );
    const files = items.filter(isZippable);
    const $vocabulary = useVocabulary();
    const [downloading, setDownloading] = useState(false);

    // Packaging runs on the server and can take a while, so the button stays
    // disabled until it finishes instead of queueing another archive.
    const downloadSelection = async (): Promise<void> => {
        if (downloading) return;

        setDownloading(true);
        try {
            await downloadMediaAsZip(files, "Library");
        } finally {
            setDownloading(false);
        }
    };

    const downloadButton = (
        <button
            type="button"
            disabled={downloading || files.length === 0}
            onClick={(): void => {
                void downloadSelection();
            }}
            className="bg-primary text-primary-foreground flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold disabled:cursor-wait disabled:opacity-50"
        >
            {downloading ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
                <Download className="h-4 w-4" />
            )}
            {$vocabulary.LIBRARY_ZIP}
        </button>
    );

    const cancelButton = (
        <button
            type="button"
            onClick={clearSelection}
            className="text-foreground hover:bg-accent rounded-md px-2 py-1.5 text-sm"
        >
            {$vocabulary.CANCEL}
        </button>
    );

    return (
        <>
            {/* Mobile: in-flow full-width bar (keeps working selection on mobile) */}
            {selectionMode && (
                <div className="bg-muted mb-3 flex flex-wrap items-center justify-between rounded-lg px-3 py-2 md:hidden">
                    <span className="text-foreground-strong text-sm font-medium">
                        {count} {$vocabulary.LIBRARY_SELECTED}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                        <SelectionActions items={items} />
                        {downloadButton}
                        {cancelButton}
                    </div>
                </div>
            )}

            {/* Desktop: floating pill docked above the footer */}
            <AnimatePresence>
                {selectionMode && (
                    <motion.div
                        initial={{ y: 24, opacity: 0 }}
                        animate={{ y: 0, opacity: 1 }}
                        exit={{ y: 24, opacity: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="fixed inset-x-0 bottom-28 z-40 hidden justify-center px-4 md:left-12 md:flex"
                    >
                        <div className="bg-muted/95 flex items-center gap-3 rounded-xl px-3 py-2 shadow-xl backdrop-blur-md">
                            <span className="text-foreground-strong pl-1 text-sm font-medium whitespace-nowrap">
                                {count} {$vocabulary.LIBRARY_SELECTED}
                            </span>
                            <SelectionActions items={items} />
                            {downloadButton}
                            {cancelButton}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </>
    );
}

/**
 * While multi-selecting on desktop, the floating action bar docks above the
 * footer and overhangs the bottom of the scroll area. Bump the scroll
 * container's bottom padding so the last rows/cards aren't hidden behind it.
 */
function SelectionScrollSpacer(): null {
    const { selectionMode } = useLibrarySelection();

    useEffect(() => {
        // Match the app's `md` variant (desktop): width >= 768 AND height >= 500.
        const mobileQuery = window.matchMedia(
            "(max-width: 767px) or (max-height: 499px)"
        );
        const container = document.getElementById("main-scroll-container");
        if (!container) return;

        const desktopSelecting = selectionMode && !mobileQuery.matches;
        // Desktop base clearance is md:pb-24 (96px). The floating bar adds ~64px.
        container.style.paddingBottom = desktopSelecting ? "160px" : "";
    }, [selectionMode]);

    return null;
}

export default function LibraryClient({
    initialData,
}: {
    initialData: ILibraryInitialData;
}): JSX.Element {
    const session = useSession();
    const folders = useLibraryFolders(
        Http,
        session?.username === initialData.username
            ? initialData.library
            : undefined
    );
    const { preferences, update } = useLibraryPreferences(
        session,
        async (value) =>
            networkStatus.get() === "online" &&
            rockIt.userManager.setLibraryPreferencesAsync(value)
    );
    const forgetMedia = useRef(folders.forgetMedia);
    useEffect(() => {
        forgetMedia.current = folders.forgetMedia;
    });
    useEffect(() => {
        const handler = (event: IMediaRemovedFromLibraryEvent): void =>
            forgetMedia.current(event.publicId);
        rockIt.eventManager.addEventListener(
            EEvent.MediaRemovedFromLibrary,
            handler
        );
        return (): void =>
            rockIt.eventManager.removeEventListener(
                EEvent.MediaRemovedFromLibrary,
                handler
            );
    }, []);
    const filters = [
        "all",
        "albums",
        "playlists",
        "songs",
        "videos",
        "stations",
        "shared",
        "offline",
    ] as const;
    const sorts = ["default", "asc", "desc", "recent"] as const;
    const views = {
        masonry: EViewMode.Masonry,
        grid: EViewMode.Grid,
    };
    const filterMode = sorts.indexOf(preferences.sort) as EFilterMode;
    const folderId = libraryFolderIdFromPath(usePathname());
    const [searchQuery, setSearchQuery] = useState("");
    const viewMode = views[preferences.view];
    const cycleView = (): void =>
        update({
            view: viewMode === EViewMode.Masonry ? "grid" : "masonry",
        });
    const library = useLibraryData({
        data: initialData.library,
        username: initialData.username,
        filterMode,
        searchQuery,
    });
    const { sharingManager } = useRuntimeServices();
    const shares = useStore(sharingManager.inboxAtom);
    const sharesLoaded = useStore(sharingManager.inboxLoadedAtom);
    const offlineIds = useOfflineLibrary(library.all);
    const foldersTab = useStore(libraryFoldersTab);
    const chosenType =
        foldersTab === folderId
            ? EContentType.Folders
            : (filters.indexOf(preferences.filter) as EContentType);
    const visibleTypes = useMemo(() => {
        const contents = libraryFolderContents(
            library.all,
            folders.state,
            folderId
        );
        const filled: [EContentType, boolean][] = [
            [EContentType.All, true],
            [
                EContentType.Folders,
                !!folders.state?.folders.some(
                    (folder) => folder.parentPublicId === folderId
                ),
            ],
            [EContentType.Albums, contents.albums.length > 0],
            [EContentType.Playlists, contents.playlists.length > 0],
            [EContentType.Songs, contents.songs.length > 0],
            [EContentType.Videos, contents.videos.length > 0],
            [EContentType.Stations, contents.stations.length > 0],
            // Shared and offline media are not kept in folders.
            [
                EContentType.Shared,
                !folderId &&
                    // Do not leave the tab before knowing that it is empty.
                    (shares.length > 0 ||
                        (chosenType === EContentType.Shared && !sharesLoaded)),
            ],
            [EContentType.Offline, !folderId && offlineIds.size > 0],
        ];
        return new Set(filled.filter(([, some]) => some).map(([type]) => type));
    }, [
        library.all,
        folders.state,
        folderId,
        shares,
        sharesLoaded,
        chosenType,
        offlineIds,
    ]);
    const activeType = visibleTypes.has(chosenType)
        ? chosenType
        : EContentType.All;
    const view = useLibraryView({
        library,
        folders: folders.state,
        folderId,
        activeType,
        filterMode,
        searchQuery,
        offlineIds,
    });
    const setActiveType = (type: EContentType): void => {
        const openFolders = type === EContentType.Folders;
        libraryFoldersTab.set(openFolders ? folderId : undefined);
        // A folder opened from the Folders tab shows everything inside it.
        update({ filter: openFolders ? "all" : filters[type] });
    };
    // Every folder is a page of its own, so it starts at the top without a search.
    const [searchedIn, setSearchedIn] = useState(folderId);
    if (searchedIn !== folderId) {
        setSearchedIn(folderId);
        setSearchQuery("");
    }
    useEffect(() => {
        document.getElementById("main-scroll-container")?.scrollTo({ top: 0 });
    }, [folderId]);
    const showsFolders =
        activeType === EContentType.All || activeType === EContentType.Folders;
    const [showUploadModal, setShowUploadModal] = useState(false);
    const $vocabulary = useVocabulary();

    const cycleSortMode = (): void =>
        update({ sort: sorts[cycleEnum(EFilterMode, filterMode)] });

    return (
        <LibrarySelectionProvider>
            <LibraryFoldersProvider
                control={folders}
                library={library.all}
                folderId={folderId}
                onCreated={(): void => {
                    // Bring the new folder into sight.
                    setSearchQuery("");
                    if (!showsFolders) setActiveType(EContentType.All);
                }}
            >
                <LibraryDragDropProvider enabled={showsFolders || !!folderId}>
                    <DropOverlay
                        enabled={!showUploadModal}
                        label={$vocabulary.ADD_TO_LIBRARY}
                        onDropLink={(url): void => {
                            void rockIt.libraryManager.addUrlToLibraryAsync(
                                url
                            );
                        }}
                    />
                    <SelectionScrollSpacer />
                    <div className="mx-4 flex flex-col">
                        {!folderId && (
                            <>
                                <LibraryHeading className="mt-4 ml-4 hidden text-4xl md:flex" />
                                <LibraryFeatured initialData={initialData} />
                            </>
                        )}
                        <LibraryToolbar
                            activeType={activeType}
                            setActiveType={setActiveType}
                            visibleTypes={visibleTypes}
                            filterMode={filterMode}
                            cycleSortMode={cycleSortMode}
                            viewMode={viewMode}
                            cycleView={cycleView}
                            searchQuery={searchQuery}
                            setSearchQuery={setSearchQuery}
                            listed={view.listed}
                            onUpload={(): void => setShowUploadModal(true)}
                        />
                        <LibrarySelectionBar />
                        <LibraryLists
                            filterMode={filterMode}
                            searchQuery={searchQuery}
                            activeType={activeType}
                            viewMode={viewMode}
                            library={library}
                            view={view}
                        />

                        <UploadModal
                            isOpen={showUploadModal}
                            onClose={(): void => setShowUploadModal(false)}
                        />
                    </div>
                </LibraryDragDropProvider>
            </LibraryFoldersProvider>
        </LibrarySelectionProvider>
    );
}
