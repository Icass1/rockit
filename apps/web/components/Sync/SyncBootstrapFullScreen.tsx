"use client";

import type { JSX } from "react";
import { SyncBootstrapScreen } from "@rockit/ui/primitives/SyncBootstrapScreen";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";

/** The first sync's progress over the whole window, in place of the app. */
export default function SyncBootstrapFullScreen(): JSX.Element {
    const vocabulary = useVocabulary();
    const locale = useLanguage();
    return (
        <main className="bg-background fixed inset-0 z-50 flex">
            <SyncBootstrapScreen vocabulary={vocabulary} locale={locale} />
        </main>
    );
}
