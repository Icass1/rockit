import type { JSX } from "react";
import { getSharedFolder } from "@/lib/server/resources";
import { SharedFolder } from "@/components/Library/SharedFolder";

export default async function SharedFolderPage({
    params,
}: {
    params: Promise<{ token: string }>;
}): Promise<JSX.Element> {
    const { token } = await params;
    return <SharedFolder folder={await getSharedFolder(token)} />;
}
