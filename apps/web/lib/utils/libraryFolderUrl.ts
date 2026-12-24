/** The page of a library folder; the top level is the library itself. */
export function libraryFolderUrl(publicId: string | null): string {
    return publicId ? `/folder/${encodeURIComponent(publicId)}` : "/library";
}

export function libraryFolderIdFromPath(pathname: string): string | null {
    const id = /^\/folder\/([^/]+)\/?$/.exec(pathname)?.[1];
    return id ? decodeURIComponent(id) : null;
}
