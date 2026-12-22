import type { ReactNode } from "react";
import { useThemedStyles, type DesignTheme } from "@rockit/ui";
import { ScrollView, StyleSheet, View } from "react-native";
import SectionTitle from "@/components/layout/SectionTitle";

interface HorizontalScrollListProps {
    title: string;
    children: ReactNode;
    contentPaddingHorizontal?: number;
}

export default function HorizontalScrollList({
    title,
    children,
    contentPaddingHorizontal,
}: HorizontalScrollListProps) {
    const styles = useThemedStyles(createStyles);
    return (
        <View style={styles.container}>
            <SectionTitle>{title}</SectionTitle>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[
                    styles.scrollContent,
                    contentPaddingHorizontal === undefined
                        ? undefined
                        : {
                              paddingStart: contentPaddingHorizontal,
                              paddingEnd: contentPaddingHorizontal,
                          },
                ]}
            >
                {children}
            </ScrollView>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: {
            marginTop: theme.spacing.lg,
        },
        scrollContent: {
            gap: theme.spacing.md,
            paddingBottom: theme.spacing.sm,
            paddingStart: theme.spacing.lg + theme.spacing.sm,
            paddingEnd: theme.spacing.lg,
        },
    });
