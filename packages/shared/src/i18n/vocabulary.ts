import type { VocabularyResponse } from "../dto/vocabularyResponse";
import type { Vocabulary } from "../models/types/vocabulary";
import english from "./en.json";

export const fallbackVocabulary: VocabularyResponse = {
    vocabulary: english,
    currentLang: "en",
};

/** Completed vocabularies by their source; a completed one is its own source. */
const completed = new WeakMap<VocabularyResponse, VocabularyResponse>();

/**
 * Missing translations and internal-key placeholders fall back to the workbook.
 * Thousands of texts are merged, several times per start, so each response is
 * completed once; treat both as immutable.
 */
export function completeVocabulary(
    data: VocabularyResponse
): VocabularyResponse {
    const known = completed.get(data);
    if (known) return known;
    const vocabulary: Record<string, string> = { ...english };
    for (const key in data.vocabulary) {
        const text = data.vocabulary[key].trim();
        if (text && text !== key) vocabulary[key] = data.vocabulary[key];
    }
    const result = { currentLang: data.currentLang, vocabulary };
    completed.set(data, result);
    completed.set(result, result);
    return result;
}

export function vocabularyText(data: VocabularyResponse): Vocabulary {
    return completeVocabulary(data).vocabulary as unknown as Vocabulary;
}

export function preferredLanguage(value: string | null | undefined): string {
    const preferences = (value ?? "en").split(",").map((entry, index) => {
        const [locale, ...parameters] = entry.trim().split(";");
        const quality = parameters.find((part) => part.trim().startsWith("q="));
        const weight = quality ? Number(quality.trim().slice(2)) : 1;
        return { locale: locale.toLowerCase().split(/[-_]/)[0], weight, index };
    });
    return (
        preferences
            .filter(
                ({ locale, weight }) =>
                    ["en", "es", "fr"].includes(locale) &&
                    Number.isFinite(weight) &&
                    weight > 0 &&
                    weight <= 1
            )
            .sort((a, b) => b.weight - a.weight || a.index - b.index)[0]
            ?.locale ?? "en"
    );
}
