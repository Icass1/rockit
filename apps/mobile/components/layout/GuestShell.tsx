import { ActionButton, useDesignTheme } from "@rockit/ui";
import { Image } from "expo-image";
import { Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVocabulary } from "@/lib/vocabulary";
import { FullPlayer, MiniPlayer } from "@/components/Player";

/** Plays shared media without an account; nothing here needs a session. */
export default function GuestShell({ onLogin }: { onLogin: () => void }) {
    const { vocabulary } = useVocabulary();
    const theme = useDesignTheme();
    const insets = useSafeAreaInsets();
    const barHeight = theme.layout.tabBar + insets.bottom;
    return (
        <View
            testID="guest-shell"
            style={{ flex: 1, backgroundColor: theme.colors.background }}
        >
            <View
                style={{
                    flex: 1,
                    alignItems: "center",
                    justifyContent: "center",
                    padding: theme.spacing.xl,
                }}
            >
                <Text
                    style={{
                        color: theme.colors["muted-foreground"],
                        fontSize: theme.typography.body,
                        textAlign: "center",
                    }}
                >
                    {vocabulary.SHARING_ACCOUNT_REQUIRED}
                </Text>
            </View>
            <FullPlayer />
            <View
                style={{
                    position: "absolute",
                    left: insets.left,
                    right: insets.right,
                    bottom: barHeight + theme.layout.miniPlayerGap,
                    zIndex: 400,
                }}
            >
                <MiniPlayer />
            </View>
            <View
                style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: barHeight,
                    paddingBottom: insets.bottom,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: theme.legacy.bgCard,
                    zIndex: 1000,
                }}
            >
                <ActionButton label={vocabulary.LOG_IN} onPress={onLogin} />
            </View>
            <View
                style={{
                    position: "absolute",
                    top: insets.top,
                    left: 0,
                    right: 0,
                    height: theme.layout.mobileHeaderHeight,
                    alignItems: "center",
                    justifyContent: "center",
                    zIndex: 1000,
                    pointerEvents: "none",
                }}
            >
                <Image
                    accessibilityLabel="RockIt!"
                    source={require("@/assets/images/logo-banner.png")}
                    style={{ width: 210, height: 68 }}
                    contentFit="contain"
                />
            </View>
        </View>
    );
}
