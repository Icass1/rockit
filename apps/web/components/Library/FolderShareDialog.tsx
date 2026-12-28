"use client";

import { useId, useState, type JSX } from "react";
import type { LibraryFolderResponse } from "@/dto";
import { Link2, Unlink } from "lucide-react";
import { Http } from "@/lib/api/browser";
import { rockIt } from "@/lib/rockit/rockIt";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";

export default function FolderShareDialog({
    folder,
    onClose,
}: {
    folder: LibraryFolderResponse;
    onClose: () => void;
}): JSX.Element {
    const v = useVocabulary();
    const title = useId();
    const [url, setUrl] = useState("");
    const [busy, setBusy] = useState(false);
    const change = async (enabled: boolean): Promise<void> => {
        if (busy) return;
        setBusy(true);
        try {
            let link = url;
            if (!link || !enabled) {
                const result = await Http.setLibraryFolderLink(
                    folder.publicId,
                    { enabled }
                );
                if (!result.isOk()) throw new Error(result.message);
                if (!enabled) {
                    rockIt.notificationManager.notifySuccess(
                        v.LIBRARY_LINK_DISABLED
                    );
                    onClose();
                    return;
                }
                if (!result.result.token) throw new Error();
                link = new URL(
                    "/shared-folder/" + encodeURIComponent(result.result.token),
                    window.location.origin
                ).href;
                setUrl(link);
            }
            await navigator.clipboard.writeText(link);
            rockIt.notificationManager.notifySuccess(v.SHARING_LINK_COPIED);
        } catch {
            rockIt.notificationManager.notifyError(
                enabled ? v.SHARING_LINK_ERROR : v.ERROR
            );
        } finally {
            setBusy(false);
        }
    };
    return (
        <Dialog open size="md" titleId={title} onClose={onClose}>
            <h2 className="truncate font-semibold" id={title}>
                {v.SHARE} · {folder.name}
            </h2>
            <p className="text-muted-foreground my-4 text-sm">
                {v.LIBRARY_FOLDER_SHARING}
            </p>
            {url && (
                <Input
                    readOnly
                    value={url}
                    aria-label={v.SHARING_COPY_LINK}
                    onFocus={(event) => event.target.select()}
                />
            )}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
                <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void change(false)}
                >
                    <Unlink size={16} />
                    {v.LIBRARY_REVOKE_LINK}
                </Button>
                <Button disabled={busy} onClick={() => void change(true)}>
                    <Link2 size={16} />
                    {v.SHARING_COPY_LINK}
                </Button>
            </div>
        </Dialog>
    );
}
