export function libraryFolderCovers(
    media: readonly { publicId: string; imageUrl?: string | null }[],
    locations: Readonly<Record<string, string>>
): Map<string, string[]> {
    const covers = new Map<string, string[]>();
    for (const item of media) {
        const id = locations[item.publicId];
        const uri = item.imageUrl?.trim();
        if (!id || !uri) continue;
        const stack = covers.get(id) ?? [];
        if (stack.length >= 3 || stack.includes(uri)) continue;
        stack.push(uri);
        covers.set(id, stack);
    }
    return covers;
}
