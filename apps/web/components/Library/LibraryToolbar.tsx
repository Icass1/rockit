"use client";

import type { JSX } from "react";
import {
    ArrowDownAZ,
    ArrowUpAZ,
    ArrowUpDown,
    ClockArrowDown,
    FolderPlus,
    Kanban,
    LayoutGrid,
    Pencil,
    SquareMousePointer,
    Upload,
} from "lucide-react";
import { EContentType } from "@/models/enums/contentType";
import { EFilterMode } from "@/models/enums/filterMode";
import { EViewMode } from "@/models/enums/viewMode";
import type { ILibraryToolbarProps } from "@/models/interfaces/libraryToolbar";
import DownloadLibraryButton from "@/components/Library/DownloadLibraryButton";
import { LibraryFilters } from "@/components/Library/LibraryFilters";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { LibraryHeading } from "@/components/Library/LibraryHeading";
import { useLibrarySelection } from "@/components/Library/LibrarySelectionContext";
import PlayLibraryButton from "@/components/Library/PlayLibraryButton";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { SearchInput } from "@/components/ui/SearchInput";

const BUTTON_CLASS =
    "bg-muted text-foreground hover:text-foreground-strong flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition select-none md:text-muted-foreground md:hover:text-foreground-strong md:h-8 md:w-8 md:bg-transparent [&>svg]:size-4 md:[&>svg]:size-5";

const SORT_ICONS = {
    [EFilterMode.DEFAULT]: ArrowUpDown,
    [EFilterMode.ASC]: ArrowDownAZ,
    [EFilterMode.DESC]: ArrowUpAZ,
    [EFilterMode.RECENTLY_ADDED]: ClockArrowDown,
};

/**
 * Heading of the user's own music, or of the open folder, with everything that
 * acts on it: options, search and type filters.
 */
export function LibraryToolbar({
    activeType,
    setActiveType,
    visibleTypes,
    filterMode,
    cycleSortMode,
    viewMode,
    cycleView,
    searchQuery,
    setSearchQuery,
    listed,
    onUpload,
}: ILibraryToolbarProps): JSX.Element {
    const $vocabulary = useVocabulary();
    const { selectionMode, enterSelectionMode } = useLibrarySelection();
    const library = useLibraryFoldersContext();
    const folderId = library?.folderId;
    const openFolder = library?.folders.find(
        (folder) => folder.publicId === folderId
    );
    const SortIcon = SORT_ICONS[filterMode];
    const ViewIcon = viewMode === EViewMode.Grid ? LayoutGrid : Kanban;

    return (
        <header className="mb-2 flex flex-col gap-3 px-4 pt-4">
            <div className="flex flex-wrap items-center gap-3">
                {folderId ? (
                    <LibraryHeading className="text-2xl md:text-4xl" />
                ) : (
                    <h2 className="text-2xl font-bold text-balance md:text-3xl">
                        {$vocabulary.LIBRARY_YOUR_MUSIC}
                    </h2>
                )}
                <PlayLibraryButton
                    activeType={activeType}
                    folderId={folderId ?? null}
                    searching={!!searchQuery.trim()}
                    listed={listed}
                />
                {!folderId && activeType === EContentType.All && (
                    <DownloadLibraryButton />
                )}

                <LibraryFilters
                    activeType={activeType}
                    setActiveType={setActiveType}
                    visibleTypes={visibleTypes}
                />
                <div className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto md:flex-nowrap md:gap-1">
                    {!selectionMode && (
                        <button
                            type="button"
                            onClick={enterSelectionMode}
                            title={$vocabulary.LIBRARY_SELECT_ITEMS}
                            className={BUTTON_CLASS}
                        >
                            <SquareMousePointer />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={cycleSortMode}
                        title={$vocabulary.LIBRARY_SORT}
                        className={BUTTON_CLASS}
                    >
                        <SortIcon />
                    </button>
                    <button
                        type="button"
                        onClick={cycleView}
                        title={
                            viewMode === EViewMode.Grid
                                ? $vocabulary.LIBRARY_VIEW_GRID
                                : $vocabulary.LIBRARY_VIEW_MASONRY
                        }
                        className={BUTTON_CLASS}
                    >
                        <ViewIcon />
                    </button>
                    {openFolder && (
                        <button
                            type="button"
                            onClick={(): void =>
                                library?.editFolder(openFolder)
                            }
                            title={$vocabulary.LIBRARY_EDIT_FOLDER}
                            className={BUTTON_CLASS}
                        >
                            <Pencil />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={(): void => library?.createFolder()}
                        title={$vocabulary.LIBRARY_NEW_FOLDER}
                        className={BUTTON_CLASS}
                    >
                        <FolderPlus />
                    </button>
                    <button
                        type="button"
                        onClick={onUpload}
                        title={$vocabulary.UPLOAD}
                        className={BUTTON_CLASS}
                    >
                        <Upload />
                    </button>
                    <SearchInput
                        className="w-full md:w-56"
                        maxLength={200}
                        placeholder={$vocabulary.SEARCH_LIBRARY}
                        value={searchQuery}
                        onChange={(event): void =>
                            setSearchQuery(event.target.value)
                        }
                    />
                </div>
            </div>
        </header>
    );
}
