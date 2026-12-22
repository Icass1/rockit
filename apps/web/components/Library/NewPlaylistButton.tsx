"use client";

import { useContext, useId, useState, type JSX } from "react";
import Image from "next/image";
import { playlistCommands } from "@rockit/shared/lib/sync/domain/commands/playlistCommands";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import { Plus } from "lucide-react";
import { useNavigate } from "@/components/Device/DeviceNavigation";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Dialog } from "@/components/ui/Dialog";

export default function NewPlaylistButton({
    variant = "card",
}: {
    variant?: "card" | "row";
}): JSX.Element {
    const [showModal, setShowModal] = useState(false);
    const [name, setName] = useState("");
    const [error, setError] = useState("");
    const client = useContext(SyncClientContext);
    const navigate = useNavigate();
    const nameId = useId();

    const $vocabulary = useVocabulary();

    const handleCreate = (): void => {
        if (!client) return;
        if (!name.trim()) {
            setError($vocabulary.ENTER_NEW_PLAYLIST_NAME);
            return;
        }
        // The playlist exists on this device at once; the server confirms it
        // in the background and a rejection is reported by the sync toast.
        const publicId = playlistCommands.create(client, name.trim());
        navigate(`/playlist/${publicId}`);
        closeModal();
    };

    const closeModal = (): void => {
        setShowModal(false);
        setName("");
        setError("");
    };

    const triggerProps = {
        role: "button" as const,
        tabIndex: 0,
        onClick: (): void => setShowModal(true),
        onKeyDown: (e: React.KeyboardEvent): false | void =>
            e.key === "Enter" && setShowModal(true),
    };

    return (
        <>
            {variant === "row" ? (
                <div
                    {...triggerProps}
                    className="hover:bg-muted flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 transition-colors"
                >
                    <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-md select-none">
                        <Image
                            alt=""
                            src="/rockit-background.png"
                            fill
                            sizes="48px"
                            className="object-cover"
                            priority
                        />
                        <Plus className="absolute inset-0 h-full w-full p-2" />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-foreground-strong truncate font-medium">
                            {$vocabulary.NEW_PLAYLIST}
                        </p>
                    </div>
                </div>
            ) : (
                <div className="mx-auto w-full max-w-62.5">
                    <div
                        {...triggerProps}
                        className="library-item flex h-full w-full max-w-full min-w-0 cursor-pointer flex-col transition-transform md:hover:scale-110"
                    >
                        <div className="cover relative aspect-square h-auto w-full">
                            <Image
                                alt=""
                                className="cover absolute top-0 left-0 aspect-square h-auto w-full rounded-md select-none"
                                src="/rockit-background.png"
                                width={600}
                                height={600}
                                sizes="(max-width: 640px) 50vw, 250px"
                                priority
                            />
                            <Plus className="cover absolute top-0 left-0 aspect-square h-auto w-full rounded-md p-6 select-none" />
                        </div>
                        <span className="min-h-6 cursor-pointer truncate text-center font-semibold">
                            {$vocabulary.NEW_PLAYLIST}
                        </span>
                    </div>
                </div>
            )}

            <Dialog
                open={showModal}
                onClose={closeModal}
                titleId={`${nameId}-title`}
                size="sm"
            >
                <h2
                    id={`${nameId}-title`}
                    className="mb-4 text-base font-semibold"
                >
                    {$vocabulary.NEW_PLAYLIST}
                </h2>
                <form
                    className="flex flex-col gap-4"
                    onSubmit={(event): void => {
                        event.preventDefault();
                        handleCreate();
                    }}
                >
                    <label htmlFor={nameId} className="text-sm font-medium">
                        {$vocabulary.NEW_PLAYLIST_NAME}
                    </label>
                    <input
                        id={nameId}
                        aria-invalid={!!error}
                        aria-describedby={error ? `${nameId}-error` : undefined}
                        className={`w-full border-b border-solid bg-transparent text-xl font-bold outline-none focus-visible:outline-none! ${
                            error
                                ? "border-destructive text-destructive-soft"
                                : "border-border-strong text-foreground-strong focus:border-foreground"
                        }`}
                        value={name}
                        type="text"
                        placeholder={$vocabulary.PLACEHOLDER_PLAYLIST_NAME}
                        onChange={(e): void => {
                            setName(e.target.value);
                            setError("");
                        }}
                    />
                    {error && (
                        <p
                            id={`${nameId}-error`}
                            role="alert"
                            className="text-destructive-soft text-sm"
                        >
                            {error}
                        </p>
                    )}

                    <div className="flex justify-end gap-3 pt-2">
                        <button
                            className="overlay-action border border-white/10"
                            type="button"
                            onClick={closeModal}
                        >
                            {$vocabulary.CANCEL}
                        </button>
                        <button
                            className="overlay-action overlay-primary"
                            type="submit"
                            disabled={!client || !name.trim()}
                        >
                            {$vocabulary.CREATE}
                        </button>
                    </div>
                </form>
            </Dialog>
        </>
    );
}
