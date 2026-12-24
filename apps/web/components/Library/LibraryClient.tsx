"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import { usePathname } from "next/navigation";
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
import { networkStatus } from "@/lib/stores/networkStatus";
import { cycleEnum } from "@/lib/utils/cycleEnum";
import { libraryFolderIdFromPath } from "@/lib/utils/libraryFolderUrl";
import DropOverlay from "@/components/DropOverlay/DropOverlay";
import { useLibraryData } from "@/components/Library/hooks/useLibraryData";
import { LibraryDragDropProvider } from "@/components/Library/LibraryDragDrop";
import { LibraryFeatured } from "@/components/Library/LibraryFeatured";
import { LibraryFoldersProvider } from "@/components/Library/LibraryFoldersContext";
import { LibraryHeading } from "@/components/Library/LibraryHeading";
import { LibraryLists } from "@/components/Library/LibraryLists";
import {
    LibrarySelectionProvider,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import { LibraryToolbar } from "@/components/Library/LibraryToolbar";
import UploadModal from "@/components/Library/UploadModal";
import { useSession } from "@/components/providers/SessionProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

function LibrarySelectionBar(): JSX.Element {
    const { selectionMode, selectedMedia, clearSelection } =
        useLibrarySelection();
    const $vocabulary = useVocabulary();
    const [downloading, setDownloading] = useState(false);

    // Packaging runs on the server and can take a while, so the button stays
    // disabled until it finishes instead of queueing another archive.
    const downloadSelection = async (): Promise<void> => {
        if (downloading) return;

        setDownloading(true);
        try {
            await downloadMediaAsZip(selectedMedia, "Library");
        } finally {
            setDownloading(false);
        }
    };

    const downloadButton = (
        <button
            type="button"
            disabled={downloading || selectedMedia.length === 0}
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
                <div className="bg-muted mb-3 flex items-center justify-between rounded-lg px-3 py-2 md:hidden">
                    <span className="text-foreground-strong text-sm font-medium">
                        {selectedMedia.length} {$vocabulary.LIBRARY_SELECTED}
                    </span>
                    <div className="flex items-center gap-2">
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
                                {selectedMedia.length}{" "}
                                {$vocabulary.LIBRARY_SELECTED}
                            </span>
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
    // Shared and offline media are not kept in folders.
    const activeType =
        folderId &&
        (preferences.filter === "shared" || preferences.filter === "offline")
            ? EContentType.All
            : (filters.indexOf(preferences.filter) as EContentType);
    const [searchQuery, setSearchQuery] = useState("");
    const viewMode = views[preferences.view];
    const setActiveType = (type: EContentType): void =>
        update({ filter: filters[type] });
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
    // Every folder is a page of its own, so it starts at the top without a search.
    const [searchedIn, setSearchedIn] = useState(folderId);
    if (searchedIn !== folderId) {
        setSearchedIn(folderId);
        setSearchQuery("");
    }
    useEffect(() => {
        document.getElementById("main-scroll-container")?.scrollTo({ top: 0 });
    }, [folderId]);
    const hasFolders =
        activeType !== EContentType.Shared &&
        activeType !== EContentType.Offline;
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
                    if (!hasFolders) setActiveType(EContentType.All);
                }}
            >
                <LibraryDragDropProvider enabled={hasFolders}>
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
                            filterMode={filterMode}
                            cycleSortMode={cycleSortMode}
                            viewMode={viewMode}
                            cycleView={cycleView}
                            searchQuery={searchQuery}
                            setSearchQuery={setSearchQuery}
                            onUpload={(): void => setShowUploadModal(true)}
                        />
                        <LibrarySelectionBar />
                        <LibraryLists
                            filterMode={filterMode}
                            searchQuery={searchQuery}
                            activeType={activeType}
                            viewMode={viewMode}
                            library={library}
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
