"use client";

import { useCallback, useContext } from "react";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";

/**
 * Ends the session with the server, then wipes the account's synced copy
 * from this device. A failed sign-out keeps the data, so the user who is
 * still signed in keeps working.
 */
export function useSignOut(): () => Promise<void> {
    const client = useContext(SyncClientContext);
    const { userManager } = useRuntimeServices();
    return useCallback(async () => {
        await userManager.signOut();
        if (userManager.sessionAtom.get()) return;
        await client?.reset();
    }, [client, userManager]);
}
