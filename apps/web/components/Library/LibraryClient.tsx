"use client";

import { useEffect, useRef, useState, type JSX } from "react";
import { usePathname } from "next/navigation";
import { EEvent, type IMediaRemovedFromLibraryEvent } from "@rockit/shared";
import { useLibraryFolders } from "@rockit/ui/headless/useLibraryFolders";
import { useLibraryPreferences } from "@rockit/ui/headless/useLibraryPreferences";
import { AnimatePresence, motion } from "framer-motion";
import {
    ArrowDownAZ,
    ArrowUpAZ,
    ArrowUpDown,
    ClockArrowDown,
    Download,
    FolderPlus,
    Kanban,
    LayoutGrid,
    LoaderCircle,
    Pencil,
    SquareMousePointer,
    Upload,
} from "lucide-react";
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
import { LibraryFilters } from "@/components/Library/LibraryFilters";
import {
    LibraryFoldersProvider,
    useLibraryFoldersContext,
} from "@/components/Library/LibraryFoldersContext";
import { LibraryHeading } from "@/components/Library/LibraryHeading";
import { LibraryLists } from "@/components/Library/LibraryLists";
import {
    LibrarySelectionProvider,
    useLibrarySelection,
} from "@/components/Library/LibrarySelectionContext";
import PlayLibraryButton from "@/components/Library/PlayLibraryButton";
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

function LibrarySelectionButton(): JSX.Element {
    const { selectionMode, enterSelectionMode } = useLibrarySelection();
    const $vocabulary = useVocabulary();

    if (selectionMode) return <></>;

    return (
        <button
            type="button"
            onClick={enterSelectionMode}
            title={$vocabulary.LIBRARY_SELECT_ITEMS}
            className="text-muted-foreground hover:bg-muted hover:text-foreground-strong flex h-8 w-8 items-center justify-center rounded-full"
        >
            <SquareMousePointer className="h-5 w-5" />
        </button>
    );
}

function LibraryFolderButtons({
    className,
}: {
    className: string;
}): JSX.Element {
    const $vocabulary = useVocabulary();
    const library = useLibraryFoldersContext();
    const open = library?.folders.find(
        (folder) => folder.publicId === library.folderId
    );

    return (
        <>
            {open && (
                <button
                    type="button"
                    onClick={(): void => library?.editFolder(open)}
                    title={$vocabulary.LIBRARY_RENAME_FOLDER}
                    className={className}
                >
                    <Pencil className="h-5 w-5" />
                </button>
            )}
            <button
                type="button"
                onClick={(): void => library?.createFolder()}
                title={$vocabulary.LIBRARY_NEW_FOLDER}
                className={className}
            >
                <FolderPlus className="h-5 w-5" />
            </button>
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
    const openFolder = folders.state?.folders.find(
        (folder) => folder.publicId === folderId
    );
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
                        {/* DESKTOP HEADER */}
                        <header className="mb-2 hidden flex-col gap-4 py-4 md:flex">
                            <div className="flex items-center gap-3">
                                {/* Left: title, with the path of the open folder */}
                                <LibraryHeading className="ml-2 text-4xl" />
                                {openFolder && (
                                    <PlayLibraryButton
                                        folderId={openFolder.publicId}
                                    />
                                )}

                                {/* Right: sort + view toggle + upload + search */}
                                <div className="ml-auto flex shrink-0 items-center gap-1">
                                    <LibrarySelectionButton />
                                    {/* Sort */}
                                    <button
                                        onClick={cycleSortMode}
                                        title={$vocabulary.LIBRARY_SORT}
                                        className="text-muted-foreground hover:text-foreground-strong flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition select-none"
                                    >
                                        {filterMode === EFilterMode.DEFAULT && (
                                            <ArrowUpDown className="h-5 w-5" />
                                        )}
                                        {filterMode === EFilterMode.ASC && (
                                            <ArrowDownAZ className="h-5 w-5" />
                                        )}
                                        {filterMode === EFilterMode.DESC && (
                                            <ArrowUpAZ className="h-5 w-5" />
                                        )}
                                        {filterMode ===
                                            EFilterMode.RECENTLY_ADDED && (
                                            <ClockArrowDown className="h-5 w-5" />
                                        )}
                                    </button>

                                    <button
                                        onClick={cycleView}
                                        title={
                                            viewMode === EViewMode.Grid
                                                ? $vocabulary.LIBRARY_VIEW_GRID
                                                : $vocabulary.LIBRARY_VIEW_MASONRY
                                        }
                                        className="text-muted-foreground hover:text-foreground-strong flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition select-none"
                                    >
                                        {viewMode === EViewMode.Grid ? (
                                            <LayoutGrid className="h-5 w-5" />
                                        ) : (
                                            <Kanban className="h-5 w-5" />
                                        )}
                                    </button>

                                    <LibraryFolderButtons className="text-muted-foreground hover:text-foreground-strong flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition select-none" />

                                    {/* Upload */}
                                    <button
                                        onClick={(): void =>
                                            setShowUploadModal(true)
                                        }
                                        title={$vocabulary.UPLOAD}
                                        className="text-muted-foreground hover:text-foreground-strong flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition select-none"
                                    >
                                        <Upload className="h-5 w-5" />
                                    </button>

                                    {/* Search - fixed width that expands on focus */}
                                    <div className="relative">
                                        <input
                                            className="bg-secondary h-8 w-56 rounded-full pr-3 pl-8 text-sm font-medium shadow transition-[width] duration-200 focus:outline-none"
                                            style={{
                                                backgroundImage:
                                                    "url(/search-icon.png)",
                                                backgroundPosition:
                                                    "10px center",
                                                backgroundSize: "13px",
                                                backgroundRepeat: "no-repeat",
                                            }}
                                            type="search"
                                            maxLength={200}
                                            placeholder={
                                                $vocabulary.SEARCH_LIBRARY
                                            }
                                            value={searchQuery}
                                            onChange={(e): void =>
                                                setSearchQuery(e.target.value)
                                            }
                                        />
                                    </div>
                                </div>
                            </div>
                            <LibraryFilters
                                activeType={activeType}
                                setActiveType={setActiveType}
                                inFolder={!!folderId}
                            />
                        </header>

                        {/* MOBILE HEADER */}
                        <header className="mb-4 flex flex-col gap-2 px-4 md:hidden">
                            {folderId && (
                                <div className="flex items-center gap-3">
                                    <LibraryHeading className="text-2xl" />
                                    {openFolder && (
                                        <PlayLibraryButton
                                            folderId={openFolder.publicId}
                                        />
                                    )}
                                </div>
                            )}
                            {/* Row 1: search + new folder + upload */}
                            <div className="flex items-center gap-2">
                                <input
                                    className="bg-secondary h-9 flex-1 rounded-full pr-3 pl-9 text-sm font-medium shadow focus:outline-none"
                                    style={{
                                        backgroundImage:
                                            "url(/search-icon.png)",
                                        backgroundPosition: "12px center",
                                        backgroundSize: "14px",
                                        backgroundRepeat: "no-repeat",
                                    }}
                                    type="search"
                                    maxLength={200}
                                    placeholder={$vocabulary.SEARCH_LIBRARY}
                                    value={searchQuery}
                                    onChange={(e): void =>
                                        setSearchQuery(e.target.value)
                                    }
                                />
                                <LibraryFolderButtons className="bg-muted text-foreground hover:bg-accent hover:text-foreground-strong flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition select-none [&>svg]:size-4" />
                                <button
                                    onClick={(): void =>
                                        setShowUploadModal(true)
                                    }
                                    title={$vocabulary.UPLOAD}
                                    className="bg-muted text-foreground hover:bg-accent hover:text-foreground-strong flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition select-none"
                                >
                                    <Upload className="h-4 w-4" />
                                </button>
                                <LibrarySelectionButton />
                            </div>

                            {/* Row 2: pills */}
                            <LibraryFilters
                                activeType={activeType}
                                setActiveType={setActiveType}
                                inFolder={!!folderId}
                            />
                        </header>

                        <LibrarySelectionBar />
                        <LibraryLists
                            initialData={initialData}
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
