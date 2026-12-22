import type { NavigationPinResponse } from "@/dto";

/**
 * Parts of the app's frame that normally load after the page, rendered into
 * the pages the service worker keeps so nothing pops in when one opens.
 */
export interface ShellSnapshot {
    pins: NavigationPinResponse[];
    streak: number | null;
}
