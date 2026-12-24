import {
    createContext,
    useContext,
    useMemo,
    useState,
    type ReactNode,
} from "react";
import type { LibraryFolderResponse } from "@rockit/shared";
import { libraryFolderCovers } from "@rockit/ui/headless/libraryFolderCovers";
import {
    canMoveLibraryFolder,
    libraryFolderPath,
} from "@rockit/ui/headless/libraryFolderTree";
import type { LibraryFoldersControl } from "@rockit/ui/headless/useLibraryFolders";
import { Folder, FolderInput, Pencil, Trash2 } from "@rockit/ui/icons";
import type {
    LibraryFoldersState,
    LibraryMovableItem,
} from "@/models/interfaces/libraryFolders";
import { useContextMenu } from "@/lib/ContextMenuContext";
import { toasterManager } from "@/lib/toasterManager";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import LibraryFolderDialog from "@/components/Library/LibraryFolderDialog";

const Context = createContext<LibraryFoldersState | null>(null);

/** The library folders, or null outside the library screens. */
export const useLibraryFoldersContext = () => useContext(Context);

const noFolders: LibraryFolderResponse[] = [];
const noLocations: Readonly<Record<string, string>> = {};

export function LibraryFoldersProvider({
    control,
    media,
    folderId,
    onCreated,
    children,
}: {
    control: LibraryFoldersControl;
    /** Everything in the library, whatever the search. */
    media: readonly { publicId: string; imageUrl?: string | null }[];
    folderId: string | null;
    onCreated: () => void;
    children: ReactNode;
}) {
    const { vocabulary } = useVocabulary();
    const { show, hide } = useContextMenu();
    const router = useTypedRouter();
    const [dialog, setDialog] = useState<{ folder?: LibraryFolderResponse }>();
    const folders = control.state?.folders ?? noFolders;
    const locations = control.state?.locations ?? noLocations;
    const mediaIds = useMemo(
        () => new Set(media.map((item) => item.publicId)),
        [media]
    );
    const covers = useMemo(
        () => libraryFolderCovers(media, { folders, locations }),
        [media, folders, locations]
    );

    const report = async (saved: Promise<boolean>) => {
        if (!(await saved)) toasterManager.notifyError(vocabulary.ERROR);
    };
    const destinations = (item: LibraryMovableItem) => {
        const folder = folders.find(
            ({ publicId }) => publicId === item.publicId
        );
        return [null, ...folders.map(({ publicId }) => publicId)].filter(
            (id) =>
                item.kind === "folder"
                    ? !!folder && canMoveLibraryFolder(folders, folder, id)
                    : mediaIds.has(item.publicId) &&
                      (locations[item.publicId] ?? null) !== id
        );
    };
    const showDestinations: LibraryFoldersState["showDestinations"] = (
        item,
        backAction
    ) =>
        show({
            title: vocabulary.LIBRARY_MOVE_TO_FOLDER,
            subtitle: item.name,
            backAction,
            options: destinations(item).map((id) => ({
                label: id
                    ? libraryFolderPath(folders, id)
                          .map(({ name }) => name)
                          .join(" / ")
                    : vocabulary.LIBRARY,
                icon: Folder,
                onPress: () => {
                    hide();
                    const folder = folders.find(
                        ({ publicId }) => publicId === item.publicId
                    );
                    if (item.kind === "media")
                        void report(control.moveMedia(item.publicId, id));
                    else if (folder)
                        void report(
                            control.updateFolder(folder, { parentPublicId: id })
                        );
                },
            })),
        });
    const showFolderMenu = (folder: LibraryFolderResponse) => {
        const { publicId, name } = folder;
        const item = { kind: "folder" as const, publicId, name };
        const empty =
            !folders.some((child) => child.parentPublicId === publicId) &&
            !Object.values(locations).includes(publicId);
        show({
            title: name,
            imageUrl: covers.get(publicId)?.[0],
            options: [
                {
                    label: vocabulary.LIBRARY_RENAME_FOLDER,
                    icon: Pencil,
                    onPress: () => {
                        hide();
                        setDialog({ folder });
                    },
                },
                ...(destinations(item).length > 0
                    ? [
                          {
                              label: vocabulary.LIBRARY_MOVE_TO_FOLDER,
                              icon: FolderInput,
                              showArrow: true,
                              onPress: () =>
                                  showDestinations(item, () =>
                                      showFolderMenu(folder)
                                  ),
                          },
                      ]
                    : []),
                ...(empty
                    ? [
                          {
                              label: vocabulary.LIBRARY_DELETE_EMPTY_FOLDER,
                              icon: Trash2,
                              destructive: true,
                              onPress: () => {
                                  hide();
                                  void control
                                      .deleteFolder(publicId)
                                      .then((deleted) => {
                                          if (!deleted)
                                              toasterManager.notifyError(
                                                  vocabulary.ERROR
                                              );
                                          else if (publicId === folderId)
                                              router.replace(
                                                  folder.parentPublicId
                                                      ? `/folder/${folder.parentPublicId}`
                                                      : "/library"
                                              );
                                      });
                              },
                          },
                      ]
                    : []),
            ],
        });
    };

    return (
        <Context.Provider
            value={{
                covers,
                canMove: (item) => destinations(item).length > 0,
                showDestinations,
                showFolderMenu,
                createFolder: () => setDialog({}),
            }}
        >
            {children}
            {dialog && (
                <LibraryFolderDialog
                    folder={dialog.folder}
                    onClose={() => setDialog(undefined)}
                    onSave={async ({ name, color }) => {
                        if (dialog.folder)
                            return control.updateFolder(dialog.folder, {
                                name,
                                color,
                            });
                        const created = await control.createFolder({
                            name,
                            parentPublicId: folders.some(
                                (folder) => folder.publicId === folderId
                            )
                                ? folderId
                                : null,
                            color: null,
                        });
                        if (created) onCreated();
                        return created;
                    }}
                />
            )}
        </Context.Provider>
    );
}
