import type { SessionResponse } from "@rockit/shared";
import { clearSessionCookie } from "@/lib/api";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

/**
 * Revoke the server cookie before leaving an authenticated browser shell.
 * ``wipeSyncedData`` (``useSyncSignOut``) erases the account from this device
 * once the server let go of the session and before the app ends it.
 */
export async function logout(
    wipeSyncedData: () => Promise<void>
): Promise<boolean> {
    const response = await Http.logoutUser();
    if (!response.isOk() && response.code !== 401) return false;
    await wipeSyncedData();
    rockIt.stop();
    await clearSessionCookie();
    return true;
}

export async function getSession(): Promise<SessionResponse | null> {
    const response = await Http.getSession();
    if (response.isOk()) return response.result;
    if (response.code === 401) return null;
    throw new Error(response.message);
}

/**
 * Ends a session the server refused, once the device's synced copy is wiped:
 * stops the app's managers and forgets the stored cookie.
 */
export async function endRefusedSession(): Promise<void> {
    rockIt.stop();
    await clearSessionCookie();
}
