import type { JSX } from "react";
import { libraryFolderPath } from "@rockit/ui/headless/libraryFolderTree";
import { FolderInput } from "lucide-react";
import type { LibraryMovableItem } from "@/models/interfaces/libraryFolders";
import { useLibraryFoldersContext } from "@/components/Library/LibraryFoldersContext";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";
import SubContextMenuContent from "@/components/ui/ContextMenu/SubContextMenu/Content";
import SubContextMenu from "@/components/ui/ContextMenu/SubContextMenu/ContextMenu";
import SubContextMenuTrigger from "@/components/ui/ContextMenu/SubContextMenu/Trigger";

/** Context menu entry listing the folders an item can go to. */
export default function MoveToFolderAction({
    item,
}: {
    item: LibraryMovableItem;
}): JSX.Element | null {
    const vocabulary = useVocabulary();
    const library = useLibraryFoldersContext();
    const destinations = library
        ? [null, ...library.folders.map((folder) => folder.publicId)].filter(
              (id) => library.canMove(item, id)
          )
        : [];
    if (!library || destinations.length === 0) return null;
    return (
        <SubContextMenu>
            <SubContextMenuTrigger>
                <FolderInput className="h-5 w-5" />
                {vocabulary.LIBRARY_MOVE_TO_FOLDER}
            </SubContextMenuTrigger>
            <SubContextMenuContent>
                {destinations.map((id) => (
                    <ContextMenuOption
                        key={id ?? "library"}
                        onClick={() => void library.move(item, id)}
                    >
                        {id
                            ? libraryFolderPath(library.folders, id)
                                  .map((folder) => folder.name)
                                  .join(" / ")
                            : vocabulary.LIBRARY}
                    </ContextMenuOption>
                ))}
            </SubContextMenuContent>
        </SubContextMenu>
    );
}
