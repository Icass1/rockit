import { useEffect, useRef, useState } from "react";
import {
    buildLinkLabel,
    publishBuildLink,
    saveBuild,
} from "@/platform/adminBuildFiles";
import type { AndroidBuildResponse, Vocabulary } from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Download, Link2 } from "@rockit/ui/icons";
import { Text, View } from "react-native";
import { Http } from "@/lib/http";
import { userManager } from "@/lib/managers/userManager";
import { toasterManager } from "@/lib/toasterManager";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminButton,
    AdminFeedback,
    AdminSection,
    useAdminStyles,
} from "@/components/Admin/AdminControls";
import AdminManualBuilds from "@/components/Admin/AdminManualBuilds";

const BUILD_PAGE_SIZE = 6;
function statusLabel(build: AndroidBuildResponse): keyof Vocabulary {
    if (build.status !== "completed") return "ADMIN_ANDROID_PENDING";
    if (build.conclusion === "cancelled") return "ADMIN_ANDROID_CANCELLED";
    if (build.conclusion !== "success") return "ADMIN_ANDROID_FAILED";
    if (build.expired) return "ADMIN_ANDROID_EXPIRED";
    return build.artifactUrl
        ? "ADMIN_ANDROID_SUCCESS"
        : "ADMIN_ANDROID_NO_ARTIFACT";
}

export default function AdminBuilds() {
    const { vocabulary: v, lang } = useVocabulary();
    const styles = useAdminStyles();
    const [limit, setLimit] = useState(BUILD_PAGE_SIZE);
    const [action, setAction] = useState<{
        runId: number;
        kind: "download" | "share";
    }>();
    const [fallback, setFallback] = useState<{ runId: number; url: string }>();
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    const resource = useAsyncResource(async () => {
        const response = await Http.getAndroidBuildHistory();
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    });
    const history = resource.data;
    const latest = history?.builds.find(
        (build) => build.artifactUrl && !build.expired
    );
    const recent =
        history?.builds.filter((build) => build.runId !== latest?.runId) ?? [];

    const runAction = async (
        build: AndroidBuildResponse,
        kind: "download" | "share"
    ) => {
        if (active.current) return;
        const controller = new AbortController();
        const session = userManager.sessionAtom.get();
        const current = () =>
            !controller.signal.aborted &&
            session === userManager.sessionAtom.get();
        active.current = controller;
        setAction({ runId: build.runId, kind });
        setFallback(undefined);
        try {
            const id = String(build.runId);
            if (kind === "download") {
                await saveBuild(
                    Http.downloadAndroidBuildURL(id),
                    `Rockit-Android-${build.number}.apk`,
                    controller.signal
                );
            } else {
                const link = Http.shareAndroidBuild(id).then((response) => {
                    if (!response.isOk() || !current())
                        throw new Error("APK link unavailable");
                    return response.result.url;
                });
                try {
                    const result = await publishBuildLink(link);
                    if (current() && result === "copied")
                        toasterManager.notifySuccess(
                            v.ADMIN_ANDROID_LINK_COPIED
                        );
                } catch {
                    const url = await link;
                    if (current()) setFallback({ runId: build.runId, url });
                }
            }
        } catch {
            if (current())
                toasterManager.notifyError(
                    kind === "download"
                        ? v.ADMIN_ANDROID_DOWNLOAD_FAILED
                        : v.ERROR
                );
        } finally {
            active.current = null;
            if (current()) setAction(undefined);
        }
    };

    const showBuild = (build: AndroidBuildResponse, isLatest = false) => (
        <View key={build.runId} style={styles.card}>
            <Text style={[styles.detail, isLatest && styles.accent]}>
                {v[isLatest ? "ADMIN_ANDROID_LATEST" : statusLabel(build)]}
            </Text>
            <Text style={styles.strong}>
                {v.ADMIN_ANDROID_RELEASE_NAME} #{build.number}
            </Text>
            <Text style={styles.detail}>
                {[
                    build.branch,
                    build.commit.slice(0, 7),
                    new Date(build.createdAt).toLocaleDateString(lang),
                ]
                    .filter(Boolean)
                    .join(" · ")}
            </Text>
            {build.expiresAt && !build.expired && (
                <Text style={styles.detail}>
                    {v.ADMIN_ANDROID_EXPIRES.replace(
                        "{date}",
                        new Date(build.expiresAt).toLocaleDateString(lang)
                    )}
                </Text>
            )}
            {history?.downloadsEnabled &&
                !build.expired &&
                build.artifactUrl && (
                    <View style={styles.actions}>
                        <AdminButton
                            label={v.ADMIN_ANDROID_DOWNLOAD_APK}
                            icon={Download}
                            primary={isLatest}
                            disabled={!!action}
                            busy={
                                action?.runId === build.runId &&
                                action.kind === "download"
                            }
                            onPress={() => void runAction(build, "download")}
                        />
                        <AdminButton
                            label={v[buildLinkLabel]}
                            icon={Link2}
                            disabled={!!action}
                            busy={
                                action?.runId === build.runId &&
                                action.kind === "share"
                            }
                            onPress={() => void runAction(build, "share")}
                        />
                    </View>
                )}
            {fallback?.runId === build.runId && (
                <Text selectable style={styles.text}>
                    {fallback.url}
                </Text>
            )}
        </View>
    );

    return (
        <AdminSection title={v.ADMIN_ANDROID_HISTORY}>
            {resource.loading && !history ? (
                <AdminFeedback loading />
            ) : resource.error ? (
                <AdminFeedback
                    message={v.ERROR}
                    retry={() => void resource.refresh()}
                />
            ) : history?.availability === "unavailable" ? (
                <AdminFeedback
                    message={v.ADMIN_ANDROID_HISTORY_UNAVAILABLE}
                    retry={() => void resource.refresh()}
                />
            ) : (
                <>
                    {history && !history.downloadsEnabled && (
                        <Text style={[styles.muted, styles.warning]}>
                            {v.ADMIN_ANDROID_DOWNLOAD_CONFIG}
                        </Text>
                    )}
                    {!history?.builds.length && (
                        <AdminFeedback
                            message={v.ADMIN_ANDROID_EMPTY}
                            retry={() => void resource.refresh()}
                        />
                    )}
                    {latest && showBuild(latest, true)}
                    {!!recent.length && (
                        <Text accessibilityRole="header" style={styles.strong}>
                            {v.ADMIN_ANDROID_RECENT}
                        </Text>
                    )}
                    {recent.slice(0, limit).map((build) => showBuild(build))}
                    {recent.length > limit && (
                        <AdminButton
                            label={v.ADMIN_ANDROID_SHOW_MORE}
                            onPress={() =>
                                setLimit((value) => value + BUILD_PAGE_SIZE)
                            }
                        />
                    )}
                </>
            )}
            <AdminManualBuilds />
        </AdminSection>
    );
}
