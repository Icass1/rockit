import { useState } from "react";
import {
    statsInsightMetrics,
    type StatsInsightsResponse,
} from "@rockit/shared";
import { ActionButton, useDesignTheme } from "@rockit/ui";
import { Text, View } from "react-native";
import { useVocabulary } from "@/lib/vocabulary";

export default function InsightsPanel({
    insights,
}: {
    insights: StatsInsightsResponse;
}) {
    const theme = useDesignTheme();
    const { vocabulary, lang } = useVocabulary();
    const [expanded, setExpanded] = useState(false);
    return (
        <View style={{ gap: theme.spacing.lg }}>
            <ActionButton
                label={vocabulary.STATS_DNA}
                selected={expanded}
                onPress={() => setExpanded((value) => !value)}
            />
            {expanded && (
                <>
                    {statsInsightMetrics(insights, vocabulary, lang).map(
                        (metric) => (
                            <View
                                key={metric.key}
                                style={{
                                    padding: theme.spacing.lg,
                                    borderRadius: theme.radius.lg,
                                    backgroundColor: theme.colors.surface,
                                    gap: theme.spacing.sm,
                                }}
                            >
                                <Text
                                    style={{
                                        color: theme.colors["muted-foreground"],
                                        fontSize: theme.typography.body,
                                    }}
                                >
                                    {metric.label}
                                </Text>
                                <Text
                                    style={{
                                        color: theme.colors.foreground,
                                        fontSize: theme.typography.title,
                                    }}
                                >
                                    {metric.value}
                                </Text>
                            </View>
                        )
                    )}
                </>
            )}
        </View>
    );
}
