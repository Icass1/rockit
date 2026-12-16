import { useDesignTheme } from "@rockit/ui";
import { SyncDiagnosticsPanel } from "@rockit/ui/primitives/SyncDiagnosticsPanel";
import { SyncRejectionToast } from "@rockit/ui/primitives/SyncRejectionToast";
import { View } from "react-native";
import { useVocabulary } from "@/lib/vocabulary";

/**
 * ``EXPO_PUBLIC_SYNC_DIAGNOSTICS=on`` shows the sync panel in development
 * builds. Expo inlines the value at build time.
 */
const DIAGNOSTICS =
    __DEV__ && process.env.EXPO_PUBLIC_SYNC_DIAGNOSTICS === "on";

/**
 * The sync engine's app-wide UI: the rejection toast and, in development
 * builds, the diagnostics panel. Mount it inside ``MobileSyncProvider``, at
 * the end of the content area above the tab bar and the player.
 */
export default function SyncShell() {
    const theme = useDesignTheme();
    const { vocabulary } = useVocabulary();
    return (
        <>
            <SyncRejectionToast vocabulary={vocabulary} />
            {DIAGNOSTICS && (
                <View
                    style={{
                        position: "absolute",
                        top: theme.spacing.xl * 3,
                        right: theme.spacing.lg,
                        width: 256,
                    }}
                >
                    <SyncDiagnosticsPanel vocabulary={vocabulary} />
                </View>
            )}
        </>
    );
}
