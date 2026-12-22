import { redirect } from "next/navigation";
import { getUserInServer } from "@/lib/getUserInServer";

/**
 * The page behind every device route (see ``matchDeviceRoute``). The service
 * worker fetches it without cookies and answers those routes with it; the
 * layout then renders the screen for the address from this device. Opened
 * directly by a signed-in user it is just another address for the home page.
 */
export default async function AppShellPage(): Promise<null> {
    const user = await getUserInServer();
    if (user && user !== "offline") redirect("/");
    return null;
}
