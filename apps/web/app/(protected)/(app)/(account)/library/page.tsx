import { JSX } from "react";
import { getUserInServer } from "@/lib/getUserInServer";
import LibraryClient from "@/components/Library/LibraryClient";

/** The library renders from the device's synced copy; the server sends the frame. */
export default async function LibraryPage(): Promise<JSX.Element> {
    if (!(await getUserInServer())) return <></>;
    return <LibraryClient />;
}
