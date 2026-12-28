"use client";

import { useId, useState, type JSX } from "react";
import type { LibraryFolderResponse } from "@/dto";
import FolderColorPicker from "@/components/Library/FolderColorPicker";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";

/** Creates a folder, or edits the given one. */
export default function LibraryFolderDialog({
    folder,
    onSave,
    onClose,
}: {
    folder?: LibraryFolderResponse;
    onSave: (change: {
        name: string;
        color: string | null;
    }) => Promise<boolean>;
    onClose: () => void;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const nameId = useId();
    const [name, setName] = useState(folder?.name ?? "");
    const [color, setColor] = useState(folder?.color ?? null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);

    const save = async (): Promise<void> => {
        if (saving || !name.trim()) return;
        setSaving(true);
        setFailed(false);
        const saved = await onSave({ name: name.trim(), color });
        if (saved) onClose();
        else {
            setSaving(false);
            setFailed(true);
        }
    };

    return (
        <Dialog open onClose={onClose} titleId={`${nameId}-title`} size="sm">
            <h2 id={`${nameId}-title`} className="mb-4 text-base font-semibold">
                {folder
                    ? vocabulary.LIBRARY_EDIT_FOLDER
                    : vocabulary.LIBRARY_NEW_FOLDER}
            </h2>
            <form
                className="flex flex-col gap-4"
                onSubmit={(event): void => {
                    event.preventDefault();
                    void save();
                }}
            >
                <Field
                    id={nameId}
                    label={vocabulary.LIBRARY_FOLDER_NAME}
                    error={failed ? vocabulary.ERROR : undefined}
                >
                    <Input
                        id={nameId}
                        autoComplete="off"
                        maxLength={80}
                        value={name}
                        aria-invalid={failed}
                        aria-describedby={
                            failed ? `${nameId}-error` : undefined
                        }
                        onChange={(event): void => {
                            setName(event.target.value);
                            setFailed(false);
                        }}
                    />
                </Field>
                <FolderColorPicker value={color} onChange={setColor} />
                <div className="flex justify-end gap-3 pt-2">
                    <Button variant="secondary" onClick={onClose}>
                        {vocabulary.CANCEL}
                    </Button>
                    <Button
                        type="submit"
                        loading={saving}
                        disabled={!name.trim()}
                    >
                        {folder ? vocabulary.SAVE : vocabulary.CREATE}
                    </Button>
                </div>
            </form>
        </Dialog>
    );
}
