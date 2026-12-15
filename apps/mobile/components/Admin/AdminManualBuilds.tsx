import { useRef, useState } from "react";
import { pickAdminApk } from "@/platform/adminBuildFiles";
import { useDesignTheme } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { ChevronDown, ChevronUp, Upload } from "@rockit/ui/icons";
import { Text, TextInput, View } from "react-native";
import type { AdminApk } from "@/models/interfaces/adminApk";
import { Http } from "@/lib/http";
import { userManager } from "@/lib/managers/userManager";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminButton,
    AdminFeedback,
    useAdminStyles,
} from "@/components/Admin/AdminControls";

const CHUNK_SIZE = 1024 * 1024;

export default function AdminManualBuilds() {
    const { vocabulary: v, lang } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useAdminStyles();
    const [expanded, setExpanded] = useState(false);
    const [file, setFile] = useState<AdminApk>();
    const [version, setVersion] = useState("");
    const [description, setDescription] = useState("");
    const [progress, setProgress] = useState<number>();
    const uploading = useRef(false);
    const busy = progress !== undefined;
    const builds = useAsyncResource(
        async () => {
            const response = await Http.getAllBuilds();
            if (!response.isOk()) throw new Error(response.message);
            return response.result.builds;
        },
        "manual-builds",
        expanded
    );

    const selectFile = async () => {
        const session = userManager.sessionAtom.get();
        try {
            const candidate = await pickAdminApk();
            if (!candidate || session !== userManager.sessionAtom.get()) return;
            if (
                candidate.size <= 0 ||
                !candidate.name.toLowerCase().endsWith(".apk")
            ) {
                toasterManager.notifyError(v.ADMIN_ONLY_APK);
                return;
            }
            setFile(candidate);
        } catch {
            if (session === userManager.sessionAtom.get())
                toasterManager.notifyError(v.ADMIN_READ_FAILED);
        }
    };

    const upload = async () => {
        if (!file || !version.trim() || uploading.current) return;
        const session = userManager.sessionAtom.get();
        const current = () =>
            !!session && session === userManager.sessionAtom.get();
        uploading.current = true;
        setProgress(0);
        try {
            const result = await Http.startChunkedUpload({
                fileName: file.name,
                totalSize: file.size,
                version: version.trim(),
                description: description.trim() || null,
            });
            if (!current()) return;
            if (!result.isOk()) throw new Error(result.message);
            const { uploadId } = result.result;
            const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
            for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
                const start = chunkIndex * CHUNK_SIZE;
                const end = Math.min(file.size, start + CHUNK_SIZE);
                const chunkData = await file.readBase64Chunk(start, end);
                if (!current()) return;
                const sent = await Http.uploadChunk({
                    uploadId,
                    chunkIndex,
                    chunkData,
                    chunkSize: end - start,
                    totalChunks,
                });
                if (!current()) return;
                if (!sent.isOk()) throw new Error(sent.message);
                setProgress(Math.round((100 * (chunkIndex + 1)) / totalChunks));
            }
            const done = await Http.completeChunkedUpload({ uploadId });
            if (!current()) return;
            if (!done.isOk()) throw new Error(done.message);
            setFile(undefined);
            setVersion("");
            setDescription("");
            toasterManager.notifySuccess(v.ADMIN_UPLOAD_SUCCESS);
            void builds.refresh();
        } catch {
            if (current()) toasterManager.notifyError(v.ADMIN_UPLOAD_FAILED);
        } finally {
            uploading.current = false;
            if (current()) setProgress(undefined);
        }
    };

    return (
        <View style={styles.list}>
            <AdminButton
                label={v.ADMIN_MANUAL_BUILDS}
                icon={expanded ? ChevronUp : ChevronDown}
                selected={expanded}
                disabled={busy}
                onPress={() => setExpanded(!expanded)}
            />
            {expanded && (
                <>
                    <View style={styles.card}>
                        <Text style={styles.muted}>
                            {v.ADMIN_MANUAL_BUILDS_DESC}
                        </Text>
                        <TextInput
                            accessibilityLabel={v.ADMIN_VERSION}
                            placeholder={v.ADMIN_VERSION}
                            placeholderTextColor={
                                theme.colors["muted-foreground"]
                            }
                            editable={!busy}
                            value={version}
                            onChangeText={setVersion}
                            style={styles.input}
                        />
                        <TextInput
                            accessibilityLabel={v.ADMIN_DESCRIPTION}
                            placeholder={v.ADMIN_DESCRIPTION_PLACEHOLDER}
                            placeholderTextColor={
                                theme.colors["muted-foreground"]
                            }
                            editable={!busy}
                            value={description}
                            onChangeText={setDescription}
                            style={styles.input}
                        />
                        <View style={styles.actions}>
                            <AdminButton
                                label={v.ADMIN_SELECT_APK}
                                disabled={busy}
                                onPress={() => void selectFile()}
                            />
                            <AdminButton
                                label={
                                    busy
                                        ? `${v.ADMIN_UPLOADING} ${progress}%`
                                        : v.ADMIN_UPLOAD_BUILD
                                }
                                icon={Upload}
                                primary
                                busy={busy}
                                disabled={!file || !version.trim()}
                                onPress={() => void upload()}
                            />
                        </View>
                        {file && <Text style={styles.detail}>{file.name}</Text>}
                    </View>
                    {builds.loading ? (
                        <AdminFeedback loading />
                    ) : builds.error ? (
                        <AdminFeedback
                            message={v.ERROR}
                            retry={() => void builds.refresh()}
                        />
                    ) : !builds.data?.length ? (
                        <AdminFeedback message={v.ADMIN_NO_BUILDS} />
                    ) : (
                        builds.data.map((build) => (
                            <View key={build.publicId} style={styles.card}>
                                <Text style={styles.strong}>
                                    {build.version}
                                </Text>
                                <Text style={styles.detail}>
                                    {build.apkFilename} ·{" "}
                                    {new Date(
                                        build.dateAdded
                                    ).toLocaleDateString(lang)}
                                </Text>
                                {build.description && (
                                    <Text style={styles.muted}>
                                        {build.description}
                                    </Text>
                                )}
                            </View>
                        ))
                    )}
                </>
            )}
        </View>
    );
}
