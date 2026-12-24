import type { LibraryFolderResponse } from "@rockit/shared";

const MAX_COVERS = 4;

/** Up to four covers per folder: its own media first, then those of its subfolders. */
export function libraryFolderCovers(
    media: readonly { publicId: string; imageUrl?: string | null }[],
    {
        folders,
        locations,
    }: {
        folders: readonly LibraryFolderResponse[];
        locations: Readonly<Record<string, string>>;
    }
): Map<string, string[]> {
    const own = new Map<string, string[]>();
    for (const item of media) {
        const id = locations[item.publicId];
        const uri = item.imageUrl?.trim();
        if (!id || !uri) continue;
        const covers = own.get(id) ?? [];
        if (covers.length >= MAX_COVERS || covers.includes(uri)) continue;
        own.set(id, [...covers, uri]);
    }
    const children = new Map<string, string[]>();
    for (const { publicId, parentPublicId } of folders)
        if (parentPublicId)
            children.set(parentPublicId, [
                ...(children.get(parentPublicId) ?? []),
                publicId,
            ]);
    return new Map(
        folders.map(({ publicId }) => {
            const covers = new Set<string>();
            const inside = new Set([publicId]);
            for (const id of inside) {
                for (const uri of own.get(id) ?? []) covers.add(uri);
                if (covers.size >= MAX_COVERS) break;
                for (const child of children.get(id) ?? []) inside.add(child);
            }
            return [publicId, [...covers].slice(0, MAX_COVERS)];
        })
    );
}
