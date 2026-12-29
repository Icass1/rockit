/**
 * Expo Router can drop the query while only the guest shell is mounted. Restore
 * it so reloading, or a tab the browser discarded, opens the same media.
 */
export function keepSharedUrl(path: string): void {
    window.history.replaceState(window.history.state, "", path);
}
