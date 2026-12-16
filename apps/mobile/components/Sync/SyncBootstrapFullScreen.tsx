import { useDesignTheme } from "@rockit/ui";
import { SyncBootstrapScreen } from "@rockit/ui/primitives/SyncBootstrapScreen";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVocabulary } from "@/lib/vocabulary";

/** The first sync's progress over the whole screen, in place of the app. */
export default function SyncBootstrapFullScreen() {
    const theme = useDesignTheme();
    const insets = useSafeAreaInsets();
    const { vocabulary, lang } = useVocabulary();
    return (
        <View
            style={{
                flex: 1,
                backgroundColor: theme.colors.background,
                paddingTop: insets.top,
                paddingBottom: insets.bottom,
            }}
        >
            <SyncBootstrapScreen vocabulary={vocabulary} locale={lang} />
        </View>
    );
}
