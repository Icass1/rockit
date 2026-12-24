import { atom } from "nanostores";

/**
 * Where the Folders tab is open: a folder, null for the library itself, or
 * undefined for nowhere. Opening a folder from it shows what is inside, and going
 * back returns to the tab. It is not saved to the account, because installed
 * clients reject a filter they do not know.
 */
export const libraryFoldersTab = atom<string | null | undefined>(undefined);
