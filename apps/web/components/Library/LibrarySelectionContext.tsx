"use client";

import {
    createContext,
    useContext,
    useMemo,
    useState,
    type JSX,
    type ReactNode,
} from "react";
import { isDownloadable, isList, isSearchResult } from "@rockit/shared";
import type { TMedia, TMediaWithSearch } from "@/models/types/media";

interface LibrarySelectionContextValue {
    selectionMode: boolean;
    selectedMedia: TMedia[];
    selectedFolders: string[];
    toggleFolder: (id: string) => void;
    isSelected: (publicId: string) => boolean;
    toggleSelection: (media: TMediaWithSearch) => void;
    enterSelectionMode: () => void;
    clearSelection: () => void;
}

const LibrarySelectionContext = createContext<
    LibrarySelectionContextValue | undefined
>(undefined);

export function isSelectable(media: TMediaWithSearch): media is TMedia {
    return !isSearchResult(media) && media.type !== "artist";
}

export function isZippable(media: TMediaWithSearch): boolean {
    if (isSearchResult(media)) return false;
    return isDownloadable(media) || isList(media);
}

function getPublicId(media: TMediaWithSearch): string | undefined {
    return "publicId" in media ? (media.publicId ?? undefined) : undefined;
}

export function LibrarySelectionProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const [selectionMode, setSelectionMode] = useState(false);
    const [selectedMedia, setSelectedMedia] = useState<TMedia[]>([]);
    const [selectedFolders, setFolders] = useState<string[]>([]);

    const value = useMemo<LibrarySelectionContextValue>(
        () => ({
            selectionMode,
            selectedMedia,
            selectedFolders,
            toggleFolder: (id) =>
                setFolders((ids) =>
                    ids.includes(id)
                        ? ids.filter((item) => item !== id)
                        : [...ids, id]
                ),
            isSelected: (publicId: string): boolean =>
                selectedMedia.some((media) => getPublicId(media) === publicId),
            toggleSelection: (media: TMediaWithSearch): void => {
                const publicId = getPublicId(media);
                if (!publicId || !isSelectable(media)) return;
                setSelectedMedia((current) =>
                    current.some((item) => getPublicId(item) === publicId)
                        ? current.filter(
                              (item) => getPublicId(item) !== publicId
                          )
                        : [...current, media]
                );
            },
            enterSelectionMode: (): void => setSelectionMode(true),
            clearSelection: (): void => {
                setSelectedMedia([]);
                setFolders([]);
                setSelectionMode(false);
            },
        }),
        [selectionMode, selectedMedia, selectedFolders]
    );

    return (
        <LibrarySelectionContext.Provider value={value}>
            {children}
        </LibrarySelectionContext.Provider>
    );
}

export function useLibrarySelection(): LibrarySelectionContextValue {
    const context = useContext(LibrarySelectionContext);
    if (!context) {
        throw new Error(
            "useLibrarySelection must be used inside LibrarySelectionProvider"
        );
    }
    return context;
}
