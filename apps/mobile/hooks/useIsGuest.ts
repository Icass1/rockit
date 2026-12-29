import { useStore } from "@nanostores/react";
import { usePlayerServices } from "@/lib/PlayerContext";

/** True while a shared link is played without an account. */
export function useIsGuest(): boolean {
    return !useStore(usePlayerServices().userManager.loggedInAtom);
}
