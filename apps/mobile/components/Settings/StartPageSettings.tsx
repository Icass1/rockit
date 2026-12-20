import { useState } from "react";
import { useStore } from "@nanostores/react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { StyleSheet, Switch, Text, View } from "react-native";
import { userManager } from "@/lib/managers/userManager";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import SettingRow from "@/components/Settings/SettingRow";

/** Whether the app opens on the library is saved to the account. */
export default function StartPageSettings() {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();
    const session = useStore(userManager.sessionAtom);
    const enabled = session?.mobileStartInLibrary === true;
    const [saving, setSaving] = useState(false);

    const handleChange = async (value: boolean) => {
        setSaving(true);
        try {
            if (!(await userManager.setMobileStartInLibraryAsync(value)))
                toasterManager.notifyError(vocabulary.ERROR);
        } catch {
            toasterManager.notifyError(vocabulary.ERROR);
        } finally {
            setSaving(false);
        }
    };

    return (
        <View>
            <SettingRow
                label={vocabulary.SETTINGS_MOBILE_START_IN_LIBRARY}
                isLast
                value={
                    <Switch
                        testID="settings-start-in-library"
                        accessibilityLabel={
                            vocabulary.SETTINGS_MOBILE_START_IN_LIBRARY
                        }
                        accessibilityHint={
                            vocabulary.SETTINGS_MOBILE_START_IN_LIBRARY_DESCRIPTION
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
                {vocabulary.SETTINGS_MOBILE_START_IN_LIBRARY_DESCRIPTION}
            </Text>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        description: {
            color: theme.legacy.gray400,
            fontSize: theme.typography.caption,
            marginTop: theme.spacing.xs,
        },
    });
