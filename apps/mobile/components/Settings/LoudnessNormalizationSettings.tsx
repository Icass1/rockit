import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { StyleSheet, Switch, Text, View } from "react-native";
import { userManager } from "@/lib/managers/userManager";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import SettingRow from "@/components/Settings/SettingRow";

/** Loudness normalization is saved to the account and applies on every device. */
export default function LoudnessNormalizationSettings() {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();
    const session = useStore(userManager.sessionAtom);
    const enabled = session?.normalizeLoudness !== false;
    const [saving, setSaving] = useState(false);

    const handleChange = async (value: boolean) => {
        setSaving(true);
        try {
            if (!(await userManager.setLoudnessNormalizationAsync(value)))
                toasterManager.notifyError(vocabulary.ERROR);
        } catch {
            toasterManager.notifyError(vocabulary.ERROR);
        } finally {
            setSaving(false);
        }
    };

    return (
        <View style={styles.container}>
            <SettingRow
                label={vocabulary.SETTINGS_LOUDNESS_NORMALIZATION}
                isLast
                value={
                    <Switch
                        accessibilityLabel={
                            vocabulary.SETTINGS_LOUDNESS_NORMALIZATION
                        }
                        accessibilityHint={
                            vocabulary.SETTINGS_LOUDNESS_NORMALIZATION_DESCRIPTION
                        }
                        value={enabled}
                        disabled={saving || !session}
                        onValueChange={(value) => void handleChange(value)}
                        trackColor={{
                            false: theme.legacy.gray800,
                            true: theme.legacy.accent,
                        }}
                        thumbColor={theme.legacy.white}
                    />
                }
            />
            <Text style={styles.description}>
                {vocabulary.SETTINGS_LOUDNESS_NORMALIZATION_DESCRIPTION}
            </Text>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: {
            marginBottom: theme.spacing.md,
        },
        description: {
            color: theme.legacy.gray400,
            fontSize: theme.typography.caption,
            marginTop: theme.spacing.xs,
        },
    });
