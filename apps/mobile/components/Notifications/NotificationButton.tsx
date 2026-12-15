import { useStore } from "@nanostores/react";
import { IconButton, useDesignTheme } from "@rockit/ui";
import { Bell } from "@rockit/ui/icons";
import { Text, View } from "react-native";
import { usePlayerServices } from "@/lib/PlayerContext";
import { useSheet } from "@/lib/SheetContext";
import { useVocabulary } from "@/lib/vocabulary";
import NotificationCenter from "@/components/Notifications/NotificationCenter";

export default function NotificationButton() {
    const theme = useDesignTheme();
    const { vocabulary } = useVocabulary();
    const { notificationInbox } = usePlayerServices();
    const unread = useStore(notificationInbox.unreadCountAtom);
    const { open, close } = useSheet();
    return (
        <View>
            <IconButton
                label={vocabulary.NOTIFICATIONS_TITLE}
                onPress={() =>
                    open({
                        content: <NotificationCenter onClose={close} />,
                        snapPoints: ["85%"],
                        scrollable: false,
                        debugLabel: "notifications",
                    })
                }
            >
                <Bell color={theme.colors.foreground} />
            </IconButton>
            {unread > 0 && (
                <Text
                    accessible={false}
                    style={{
                        position: "absolute",
                        right: 0,
                        top: 0,
                        color: theme.colors["primary-foreground"],
                        backgroundColor: theme.colors.primary,
                        borderRadius: theme.radius.full,
                        paddingHorizontal: theme.spacing.xs,
                        fontSize: theme.typography.caption,
                    }}
                >
                    {unread}
                </Text>
            )}
        </View>
    );
}
