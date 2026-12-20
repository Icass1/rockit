const months = [
    "january",
    "february",
    "march",
    "april",
    "may",
    "june",
    "july",
    "august",
    "september",
    "october",
    "november",
    "december",
];
export function featuredArtworkPath(kind: string, now = new Date()): string {
    if (kind === "spain") return "/recap-covers/april.png";
    if (kind === "global") return "/recap-covers/august.png";
    if (kind === "new-music-spain") return "/recap-covers/march.png";
    if (kind !== "last-month") return "/rockit-background.png";
    return `/recap-covers/${months[(now.getMonth() + 11) % 12]}.png`;
}
