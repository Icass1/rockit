import { useEffect, useState } from "react";
import type { AdminSearchResultItem, Vocabulary } from "@rockit/shared";
import { useDesignTheme } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Image } from "expo-image";
import { Text, TextInput, View } from "react-native";
import { Http } from "@/lib/http";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminFeedback,
    AdminSection,
    useAdminStyles,
} from "@/components/Admin/AdminControls";

const types = {
    album: "ALBUM",
    artist: "ARTIST",
    playlist: "PLAYLIST",
    song: "SONG",
    video: "VIDEO",
    radio: "RADIO",
} satisfies Record<AdminSearchResultItem["type"], keyof Vocabulary>;

export default function AdminMediaSearch() {
    const { vocabulary: v } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useAdminStyles();
    const [query, setQuery] = useState("");
    const [submitted, setSubmitted] = useState("");
    const term = query.trim();

    useEffect(() => {
        const timer = setTimeout(() => setSubmitted(term), 300);
        return () => clearTimeout(timer);
    }, [term]);

    const resource = useAsyncResource(
        async () => {
            const result = await Http.searchMedia(submitted, 20);
            if (!result.isOk()) throw new Error(result.message);
            return result.result.results;
        },
        submitted,
        !!submitted
    );

    return (
        <AdminSection title={v.ADMIN_SEARCH_TITLE}>
            <TextInput
                accessibilityLabel={v.ADMIN_SEARCH_TITLE}
                placeholder={v.ADMIN_SEARCH_PLACEHOLDER}
                placeholderTextColor={theme.colors["muted-foreground"]}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => setSubmitted(term)}
                returnKeyType="search"
                autoCorrect={false}
                maxLength={200}
                style={styles.input}
            />
            {!term ? (
                <AdminFeedback message={v.ADMIN_SEARCH_PROMPT} />
            ) : term !== submitted || resource.loading ? (
                <AdminFeedback loading />
            ) : resource.error ? (
                <AdminFeedback
                    message={v.ERROR}
                    retry={() => void resource.refresh()}
                />
            ) : !resource.data?.length ? (
                <AdminFeedback message={v.ADMIN_SEARCH_NO_RESULTS} />
            ) : (
                <View style={styles.list}>
                    {resource.data.map((item) => (
                        <View
                            key={`${item.provider}:${item.type}:${item.internalId}`}
                            style={[styles.card, styles.row]}
                        >
                            {item.imageUrl && (
                                <Image
                                    source={item.imageUrl}
                                    style={{
                                        width: 42,
                                        height: 42,
                                        borderRadius: theme.radius.sm,
                                    }}
                                />
                            )}
                            <View style={styles.grow}>
                                <Text style={styles.strong}>{item.name}</Text>
                                {item.subtitle && (
                                    <Text style={styles.muted}>
                                        {item.subtitle}
                                    </Text>
                                )}
                                <Text style={styles.detail}>
                                    {v[types[item.type]]} · {item.provider}
                                </Text>
                                {item.publicId && (
                                    <Text selectable style={styles.detail}>
                                        {item.publicId}
                                    </Text>
                                )}
                            </View>
                            <Text style={styles.detail}>
                                {item.score.toFixed(2)}
                            </Text>
                        </View>
                    ))}
                </View>
            )}
        </AdminSection>
    );
}
