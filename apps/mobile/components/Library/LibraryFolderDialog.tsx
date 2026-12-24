import { useState } from "react";
import type { LibraryFolderResponse } from "@rockit/shared";
import {
    ActionButton,
    libraryFolderColors,
    useDesignTheme,
    useThemedStyles,
    type DesignTheme,
} from "@rockit/ui";
import {
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { useVocabulary } from "@/lib/vocabulary";

interface LibraryFolderDialogProps {
    folder?: LibraryFolderResponse;
    onSave: (change: {
        name: string;
        color: string | null;
    }) => Promise<boolean>;
    onClose: () => void;
}

/** Creates a folder, or edits the given one. */
export default function LibraryFolderDialog({
    folder,
    onSave,
    onClose,
}: LibraryFolderDialogProps) {
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const { vocabulary } = useVocabulary();
    const [name, setName] = useState(folder?.name ?? "");
    const [color, setColor] = useState(folder?.color ?? null);
    const [saving, setSaving] = useState(false);
    const [failed, setFailed] = useState(false);

    const save = async () => {
        if (saving || !name.trim()) return;
        setSaving(true);
        setFailed(false);
        if (await onSave({ name: name.trim(), color })) {
            onClose();
            return;
        }
        setSaving(false);
        setFailed(true);
    };

    return (
        <Modal
            visible
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : undefined}
                style={styles.screen}
            >
                <Pressable
                    style={[StyleSheet.absoluteFill, styles.backdrop]}
                    onPress={onClose}
                    accessibilityElementsHidden
                    importantForAccessibility="no"
                />
                <View style={styles.card} accessibilityViewIsModal>
                    <Text accessibilityRole="header" style={styles.title}>
                        {folder
                            ? vocabulary.LIBRARY_RENAME_FOLDER
                            : vocabulary.LIBRARY_NEW_FOLDER}
                    </Text>
                    <TextInput
                        autoFocus
                        value={name}
                        maxLength={80}
                        onChangeText={(value) => {
                            setName(value);
                            setFailed(false);
                        }}
                        onSubmitEditing={() => void save()}
                        returnKeyType="done"
                        accessibilityLabel={vocabulary.LIBRARY_FOLDER_NAME}
                        placeholder={vocabulary.LIBRARY_FOLDER_NAME}
                        placeholderTextColor={theme.colors["muted-foreground"]}
                        style={styles.input}
                    />
                    {failed && (
                        <Text accessibilityRole="alert" style={styles.error}>
                            {vocabulary.ERROR}
                        </Text>
                    )}
                    {folder && (
                        <View
                            accessibilityLabel={vocabulary.LIBRARY_FOLDER_COLOR}
                            style={styles.colors}
                        >
                            {libraryFolderColors.map((option, index) => {
                                const selected =
                                    (color ?? libraryFolderColors[0]) ===
                                    option;
                                return (
                                    <Pressable
                                        key={option}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected }}
                                        accessibilityLabel={`${vocabulary.LIBRARY_FOLDER_COLOR} ${index + 1}`}
                                        style={styles.colorTarget}
                                        onPress={() => setColor(option)}
                                    >
                                        <View
                                            style={[
                                                styles.color,
                                                { backgroundColor: option },
                                                selected && styles.selected,
                                            ]}
                                        />
                                    </Pressable>
                                );
                            })}
                        </View>
                    )}
                    <View style={styles.actions}>
                        <ActionButton
                            label={vocabulary.CANCEL}
                            onPress={onClose}
                        />
                        <ActionButton
                            selected
                            label={folder ? vocabulary.SAVE : vocabulary.CREATE}
                            disabled={saving || !name.trim()}
                            onPress={() => void save()}
                        />
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        screen: {
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            padding: theme.spacing.xl,
        },
        backdrop: { backgroundColor: theme.colors.scrim },
        card: {
            width: "100%",
            maxWidth: 384,
            gap: theme.spacing.lg,
            padding: theme.spacing.xl,
            borderRadius: theme.radius.lg,
            backgroundColor: theme.colors.surface,
        },
        title: {
            color: theme.colors.foreground,
            fontSize: theme.typography.subtitle,
            fontWeight: "600",
        },
        input: {
            minHeight: theme.layout.touchTarget,
            paddingHorizontal: theme.spacing.md,
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.secondary,
            color: theme.colors.foreground,
            fontSize: theme.typography.label,
        },
        error: { color: theme.colors.destructive },
        colors: { flexDirection: "row", flexWrap: "wrap" },
        colorTarget: {
            width: theme.layout.touchTarget,
            height: theme.layout.touchTarget,
            alignItems: "center",
            justifyContent: "center",
        },
        color: { width: 30, height: 30, borderRadius: 15 },
        selected: { borderWidth: 2, borderColor: theme.colors.foreground },
        actions: {
            flexDirection: "row",
            justifyContent: "flex-end",
            gap: theme.spacing.md,
        },
    });
