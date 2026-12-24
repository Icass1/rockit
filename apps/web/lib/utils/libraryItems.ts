import { EFilterMode } from "@/models/enums/filterMode";

export type SearchableItem = {
    name?: string;
    artists?: Array<{ name: string }>;
    owner?: string | { name?: string };
};

export function filterBySearch<T extends SearchableItem>(
    items: T[],
    query: string
): T[] {
    if (!query.trim()) return items;
    const q = query.toLowerCase();
    return items.filter((item): boolean => {
        if ((item.name?.toLowerCase() ?? "").includes(q)) return true;
        if (
            item.artists?.some((a): boolean => a.name.toLowerCase().includes(q))
        )
            return true;
        const ownerStr =
            typeof item.owner === "string"
                ? item.owner
                : (item.owner?.name ?? "");
        if (ownerStr.toLowerCase().includes(q)) return true;
        return false;
    });
}

export function sortItems<
    T extends { name?: string; dateAdded?: string | null },
>(items: T[], mode: EFilterMode): T[] {
    if (mode === EFilterMode.DEFAULT) return items;
    if (mode === EFilterMode.RECENTLY_ADDED) {
        return [...items].sort((a, b): number => {
            const dateA = a.dateAdded ?? "";
            const dateB = b.dateAdded ?? "";
            return dateB.localeCompare(dateA);
        });
    }
    return [...items].sort((a, b): number => {
        const nameA = a.name?.toLowerCase() ?? "";
        const nameB = b.name?.toLowerCase() ?? "";
        return mode === EFilterMode.ASC
            ? nameA.localeCompare(nameB)
            : nameB.localeCompare(nameA);
    });
}
