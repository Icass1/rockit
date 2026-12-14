import { useEffect, useState } from "react";
import { useStore } from "@nanostores/react";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import {
    AppState,
    Platform,
    Pressable,
    StyleSheet,
    Switch,
    Text,
    View,
} from "react-native";
import { AudioIntegrationService } from "@/lib/audio/AudioIntegration";
import { bluetoothAutoplayManager as manager } from "@/lib/managers/bluetoothAutoplayManager";
import { useVocabulary } from "@/lib/vocabulary";
import SettingRow from "@/components/Settings/SettingRow";

export default function AudioDeviceSettings() {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();
    const settings = useStore(manager.settingsAtom);
    const busy = useStore(manager.busyAtom);
    const [autoPlayHeadset, setAutoPlayHeadset] = useState(
        () => AudioIntegrationService.getConfig().autoPlayOnWiredHeadsetConnect
    );

    useEffect(() => {
        void manager.refresh();
        const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") void manager.refresh();
        });
        return () => subscription.remove();
    }, []);

    const toggle = (
        label: string,
        value: boolean,
        onChange: (value: boolean) => void
    ) => (
        <Switch
            accessibilityLabel={label}
            value={value}
            disabled={busy}
            onValueChange={onChange}
            trackColor={{
                false: theme.legacy.gray800,
                true: theme.legacy.accent,
            }}
            thumbColor={theme.legacy.white}
        />
    );

    const headsetSetting = (
        <SettingRow
            label={vocabulary.AUDIO_AUTOPLAY_HEADSET}
            isLast
            value={toggle(
                vocabulary.AUDIO_AUTOPLAY_HEADSET,
                autoPlayHeadset,
                (value) => {
                    setAutoPlayHeadset(value);
                    AudioIntegrationService.setConfig({
                        autoPlayOnWiredHeadsetConnect: value,
                    });
                }
            )}
        />
    );

    if (!manager.supported) {
        return (
            <View style={styles.container}>
                <Text style={styles.description}>
                    {Platform.OS === "ios"
                        ? vocabulary.AUDIO_BLUETOOTH_IOS
                        : vocabulary.AUDIO_BLUETOOTH_REBUILD}
                </Text>
                {headsetSetting}
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <Text style={styles.description}>
                {vocabulary.AUDIO_BLUETOOTH_DESCRIPTION}
            </Text>
            {settings && (
                <>
                    <SettingRow
                        label={vocabulary.AUDIO_AUTOPLAY_BLUETOOTH}
                        value={toggle(
                            vocabulary.AUDIO_AUTOPLAY_BLUETOOTH,
                            settings.enabled,
                            (enabled) => void manager.update({ enabled })
                        )}
                    />
                    {settings.enabled && (
                        <>
                            {!settings.permissionGranted && (
                                <Text style={styles.description}>
                                    {vocabulary.AUDIO_BLUETOOTH_PERMISSION}
                                </Text>
                            )}
                            {!settings.canStartInBackground && (
                                <>
                                    <Text style={styles.description}>
                                        {
                                            vocabulary.AUDIO_BLUETOOTH_BACKGROUND_PERMISSION
                                        }
                                    </Text>
                                    <Pressable
                                        accessibilityRole="button"
                                        style={styles.button}
                                        onPress={() =>
                                            void manager.openBackgroundSettings()
                                        }
                                    >
                                        <Text style={styles.action}>
                                            {
                                                vocabulary.AUDIO_BLUETOOTH_ALLOW_BACKGROUND
                                            }
                                        </Text>
                                    </Pressable>
                                </>
                            )}
                            <SettingRow
                                label={vocabulary.AUDIO_BLUETOOTH_SELECTED_ONLY}
                                value={toggle(
                                    vocabulary.AUDIO_BLUETOOTH_SELECTED_ONLY,
                                    settings.selectedOnly,
                                    (selectedOnly) =>
                                        void manager.update({ selectedOnly })
                                )}
                            />
                            <SettingRow
                                label={vocabulary.AUDIO_BLUETOOTH_OPEN}
                                value={toggle(
                                    vocabulary.AUDIO_BLUETOOTH_OPEN,
                                    settings.openOnConnect,
                                    (openOnConnect) =>
                                        void manager.update({ openOnConnect })
                                )}
                            />
                            {settings.openOnConnect &&
                                !settings.canOpenAutomatically && (
                                    <>
                                        <Text style={styles.description}>
                                            {
                                                vocabulary.AUDIO_BLUETOOTH_LAUNCH_PERMISSION
                                            }
                                        </Text>
                                        <Pressable
                                            accessibilityRole="button"
                                            style={styles.button}
                                            onPress={() =>
                                                void manager.openLaunchSettings()
                                            }
                                        >
                                            <Text style={styles.action}>
                                                {
                                                    vocabulary.AUDIO_BLUETOOTH_ALLOW_OPEN
                                                }
                                            </Text>
                                        </Pressable>
                                    </>
                                )}
                            {settings.selectedOnly && (
                                <>
                                    <Text style={styles.description}>
                                        {
                                            vocabulary.AUDIO_BLUETOOTH_DEVICES_DESCRIPTION
                                        }
                                    </Text>
                                    {settings.devices.map((device) => (
                                        <SettingRow
                                            key={device.address}
                                            label={device.name}
                                            value={toggle(
                                                device.name,
                                                settings.selectedDevices.includes(
                                                    device.address
                                                ),
                                                (selected) =>
                                                    void manager.toggleDevice(
                                                        device.address,
                                                        selected
                                                    )
                                            )}
                                        />
                                    ))}
                                    {settings.devices.length === 0 && (
                                        <Text style={styles.description}>
                                            {
                                                vocabulary.AUDIO_BLUETOOTH_NO_DEVICES
                                            }
                                        </Text>
                                    )}
                                </>
                            )}
                        </>
                    )}
                </>
            )}
            <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.button}
                onPress={() => void manager.loadDevices()}
            >
                <Text style={styles.action}>
                    {vocabulary.AUDIO_BLUETOOTH_REFRESH}
                </Text>
            </Pressable>
            {headsetSetting}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        container: { paddingVertical: theme.spacing.xs, gap: theme.spacing.md },
        description: {
            color: theme.legacy.gray400,
            fontSize: theme.typography.label,
        },
        button: { minHeight: 44, justifyContent: "center" },
        action: {
            color: theme.legacy.accent,
            fontSize: theme.typography.label,
        },
    });
