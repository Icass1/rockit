"use client";

import { useContext, useId, useState, type JSX } from "react";
import type { BasePlaylistWithoutMediasResponse } from "@rockit/shared";
import { playlistCommands } from "@rockit/shared/lib/sync/domain/commands/playlistCommands";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Dialog } from "@/components/ui/Dialog";
import { Input } from "@/components/ui/Input";

export default function RenamePlaylistDialog({
    playlist,
    onClose,
}: {
    playlist: BasePlaylistWithoutMediasResponse;
    onClose: () => void;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const client = useContext(SyncClientContext);
    const nameId = useId();
    const [name, setName] = useState(playlist.name);

    const unchanged = !name.trim() || name.trim() === playlist.name;
    const handleSave = (): void => {
        if (!client || unchanged) return;
        // Applies at once; a rejection is reported by the sync rejection toast.
        playlistCommands.rename(client, playlist.publicId, name);
        onClose();
    };

    return (
        <Dialog open onClose={onClose} titleId={`${nameId}-title`} size="sm">
            <h2 id={`${nameId}-title`} className="mb-4 text-base font-semibold">
                {vocabulary.PLAYLIST_RENAME}
            </h2>
            <form
                className="flex flex-col gap-4"
                onSubmit={(event): void => {
                    event.preventDefault();
                    handleSave();
                }}
            >
                <label htmlFor={nameId} className="text-sm font-medium">
                    {vocabulary.NEW_PLAYLIST_NAME}
                </label>
                <Input
                    id={nameId}
                    className="border-border-strong text-foreground-strong focus:border-foreground w-full border-b bg-transparent text-xl font-bold outline-none"
                    value={name}
                    onChange={(event): void => setName(event.target.value)}
                    onFocus={(event): void => event.target.select()}
                />
                <div className="flex justify-end gap-3 pt-2">
                    <button
                        type="button"
                        className="overlay-action border border-white/10"
                        onClick={onClose}
                    >
                        {vocabulary.CANCEL}
                    </button>
                    <button
                        type="submit"
                        className="overlay-action overlay-primary"
                        disabled={!client || unchanged}
                    >
                        {vocabulary.SAVE}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}
