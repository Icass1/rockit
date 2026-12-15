import {
    IconButton,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import {
    ArrowLeft,
    BarChart3,
    MessageSquare,
    Search,
    ShieldCheck,
    Smartphone,
} from "@rockit/ui/icons";
import { useLocalSearchParams } from "expo-router";
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from "react-native";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import AdminBuilds from "@/components/Admin/AdminBuilds";
import AdminMediaSearch from "@/components/Admin/AdminMediaSearch";
import AdminRequests from "@/components/Admin/AdminRequests";
import AdminStats from "@/components/Admin/AdminStats";

const tabs = [
    {
        id: "builds",
        label: "ADMIN_TAB_BUILDS",
        icon: Smartphone,
        Panel: AdminBuilds,
    },
    {
        id: "search",
        label: "ADMIN_TAB_SEARCH",
        icon: Search,
        Panel: AdminMediaSearch,
    },
    {
        id: "requests",
        label: "ADMIN_TAB_REQUESTS",
        icon: MessageSquare,
        Panel: AdminRequests,
    },
    { id: "stats", label: "STATS", icon: BarChart3, Panel: AdminStats },
] as const;

export default function AdminScreen() {
    const { tab } = useLocalSearchParams<{ tab?: string }>();
    const router = useTypedRouter();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { width, fontScale } = useWindowDimensions();
    const { vocabulary: v } = useVocabulary();
    const { id: activeId, Panel } =
        tabs.find(({ id }) => id === tab) ?? tabs[0];
    const wrap = Math.min(width, 640) / fontScale < 340;

    return (
        <View style={styles.page}>
            <View style={styles.header}>
                <IconButton
                    label={v.UI_BACK}
                    onPress={() => router.replace("/(app)/settings")}
                >
                    <ArrowLeft size={21} color={theme.colors.foreground} />
                </IconButton>
                <Text accessibilityRole="header" style={styles.title}>
                    {v.ADMIN_WORKSPACE_TITLE}
                </Text>
                <ShieldCheck size={23} color={theme.colors.primary} />
            </View>
            <View accessibilityRole="tablist" style={styles.tabs}>
                {tabs.map(({ id, label, icon: Icon }) => {
                    const selected = id === activeId;
                    const color = selected
                        ? theme.colors["foreground-strong"]
                        : theme.colors["muted-foreground"];
                    return (
                        <Pressable
                            key={id}
                            accessibilityRole="tab"
                            accessibilityState={{ selected }}
                            onPress={() => router.router.setParams({ tab: id })}
                            style={({ pressed }) => [
                                styles.tab,
                                wrap && styles.wrappedTab,
                                selected && styles.selected,
                                pressed && styles.pressed,
                            ]}
                        >
                            <Icon
                                size={18}
                                color={selected ? theme.colors.primary : color}
                            />
                            <Text style={[styles.tabLabel, { color }]}>
                                {v[label]}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>
            <ScrollView
                key={activeId}
                style={styles.scroll}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
            >
                <Panel />
            </ScrollView>
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        page: {
            flex: 1,
            width: "100%",
            maxWidth: 640,
            alignSelf: "center",
            paddingTop: theme.layout.mobileContentTop,
        },
        header: {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            paddingRight: theme.spacing.lg,
            paddingLeft: theme.spacing.xs,
            paddingBottom: theme.spacing.sm,
        },
        title: {
            flex: 1,
            color: theme.colors["foreground-strong"],
            fontSize: theme.typography.title,
            fontWeight: "700",
        },
        tabs: {
            flexDirection: "row",
            flexWrap: "wrap",
            gap: theme.spacing.xs,
            marginHorizontal: theme.spacing.lg,
            marginBottom: theme.spacing.md,
        },
        tab: {
            flex: 1,
            minWidth: 0,
            minHeight: 52,
            justifyContent: "center",
            alignItems: "center",
            gap: theme.spacing.xs,
            padding: theme.spacing.xs,
            borderRadius: theme.radius.md,
        },
        wrappedTab: { flexBasis: "45%", flexDirection: "row", minHeight: 44 },
        selected: { backgroundColor: theme.colors.secondary },
        pressed: { opacity: 0.75 },
        tabLabel: {
            flexShrink: 1,
            textAlign: "center",
            fontSize: theme.typography.caption,
            fontWeight: "600",
        },
        scroll: { flex: 1 },
        content: {
            paddingHorizontal: theme.spacing.lg,
            paddingBottom: theme.spacing.xl,
        },
    });
