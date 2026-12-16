import type {
    BasePlaylistWithoutMediasResponse,
    SyncCollectionRow,
} from "@/dto";

const EDITOR_ROLES: ReadonlySet<string> = new Set(["OWNER", "EDITOR"]);

/** Whether the viewer may change a playlist's name or entries. */
export function canEditSyncPlaylist(
    row: SyncCollectionRow,
    viewerPublicId: string
): boolean {
    const summary = row.summary;
    if (summary.type !== "playlist") return false;
    if (summary.owner.publicId === viewerPublicId) return true;
    return summary.contributors.some(
        (contributor) =>
            contributor.userPublicId === viewerPublicId &&
            EDITOR_ROLES.has(contributor.role)
    );
}

/** Whether the viewer owns a playlist, by its owner or an owner role. */
export function isSyncPlaylistOwner(
    summary: Pick<BasePlaylistWithoutMediasResponse, "owner" | "contributors">,
    viewerPublicId: string
): boolean {
    if (summary.owner.publicId === viewerPublicId) return true;
    return summary.contributors.some(
        (contributor) =>
            contributor.userPublicId === viewerPublicId &&
            contributor.role === "OWNER"
    );
}
