const PREFIX = "rockit-sync-";

/** The storage namespace (database name) of one account on this device. */
export function syncStorageName(userPublicId: string): string {
    if (!userPublicId) throw new Error("Sync storage needs a user id");
    return `${PREFIX}${userPublicId}`;
}
