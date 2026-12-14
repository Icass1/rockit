"use client";

import { useState, type JSX } from "react";
import { useStore } from "@nanostores/react";
import { useSettingsFeedback } from "@/hooks/useSettingsFeedback";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { Checkbox } from "@/components/ui/Checkbox";

export default function LoudnessNormalizationSetting(): JSX.Element {
    const vocabulary = useVocabulary();
    const { userManager } = useRuntimeServices();
    const session = useStore(userManager.sessionAtom);
    const enabled = session?.normalizeLoudness !== false;
    const [saving, setSaving] = useState(false);
    const notifySaved = useSettingsFeedback();

    return (
        <div className="flex items-center justify-between gap-4">
            <div>
                <label
                    htmlFor="normalize-loudness"
                    className="text-sm font-medium"
                >
                    {vocabulary.SETTINGS_LOUDNESS_NORMALIZATION}
                </label>
                <p
                    id="normalize-loudness-description"
                    className="text-muted-foreground mt-1 text-xs"
                >
                    {vocabulary.SETTINGS_LOUDNESS_NORMALIZATION_DESCRIPTION}
                </p>
            </div>
            <Checkbox
                id="normalize-loudness"
                checked={enabled}
                disabled={saving || !session}
                aria-describedby="normalize-loudness-description"
                onChange={async (event): Promise<void> => {
                    setSaving(true);
                    try {
                        if (
                            await userManager.setLoudnessNormalizationAsync(
                                event.target.checked
                            )
                        )
                            notifySaved();
                    } finally {
                        setSaving(false);
                    }
                }}
            />
        </div>
    );
}
