import { useRef, useState } from "react";
import type { UserRequestResponse, Vocabulary } from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Check, X } from "@rockit/ui/icons";
import { Text, View } from "react-native";
import { Http } from "@/lib/http";
import { userManager } from "@/lib/managers/userManager";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminButton,
    AdminFeedback,
    AdminSection,
    useAdminStyles,
} from "@/components/Admin/AdminControls";
import AdminLyricsProposal from "@/components/Admin/AdminLyricsProposal";

const PAGE_SIZE = 15;
const labels = {
    PENDING: "PENDING",
    ACCEPTED: "ADMIN_STATUS_ACCEPTED",
    REJECTED: "ADMIN_STATUS_REJECTED",
} as const;
const types = {
    LYRICS: "LYRICS",
    TITLE: "EDIT_METADATA_FIELD_TITLE",
    ARTIST: "EDIT_METADATA_FIELD_ARTIST",
    ALBUM: "EDIT_METADATA_FIELD_ALBUM",
    GENRE: "EDIT_METADATA_FIELD_GENRE",
    METADATA: "EDIT_METADATA",
    COVER_ART: "PLAYER_ARTWORK_COVER",
    OTHER: "ADMIN_REQUESTS",
} as const satisfies Record<
    UserRequestResponse["requestType"],
    keyof Vocabulary
>;
type RequestFilter = keyof typeof labels | "ALL";

export default function AdminRequests() {
    const { vocabulary: v, lang } = useVocabulary();
    const styles = useAdminStyles();
    const [filter, setFilter] = useState<RequestFilter>("PENDING");
    const [page, setPage] = useState(0);
    const [reviewing, setReviewing] = useState<{
        id: string;
        status: "ACCEPTED" | "REJECTED";
    }>();
    const pending = useRef(false);
    const [error, setError] = useState<string>();
    const stats = useAsyncResource(async () => {
        const response = await Http.getRequestStats();
        if (!response.isOk()) throw new Error(response.message);
        return response.result;
    });
    const requests = useAsyncResource(async () => {
        const response = await Http.getAllRequests({
            status: filter === "ALL" ? null : filter,
            limit: PAGE_SIZE + 1,
            offset: page * PAGE_SIZE,
        });
        if (!response.isOk()) throw new Error(response.message);
        return response.result.requests;
    }, `${filter}:${page}`);
    const rows = requests.data ?? [];
    const filters = [
        ["PENDING", v.PENDING, stats.data?.pending],
        ["ACCEPTED", v.ADMIN_STATUS_ACCEPTED, stats.data?.accepted],
        ["REJECTED", v.ADMIN_STATUS_REJECTED, stats.data?.rejected],
        ["ALL", v.NOTIFICATIONS_ALL, stats.data?.total],
    ] as const;

    const review = async (id: string, status: "ACCEPTED" | "REJECTED") => {
        if (pending.current) return;
        const session = userManager.sessionAtom.get();
        const current = () =>
            !!session && session === userManager.sessionAtom.get();
        pending.current = true;
        setReviewing({ id, status });
        setError(undefined);
        try {
            const response = await Http.reviewRequest(id, {
                status,
                reviewComment: null,
            });
            if (!current()) return;
            if (response.isOk()) {
                await Promise.all([requests.refresh(), stats.refresh()]);
            } else {
                setError(
                    typeof response.detail === "string" &&
                        Object.hasOwn(v, response.detail)
                        ? v[response.detail as keyof Vocabulary]
                        : v.EDIT_METADATA_ERROR
                );
            }
        } catch {
            if (current()) setError(v.EDIT_METADATA_ERROR);
        } finally {
            pending.current = false;
            if (current()) setReviewing(undefined);
        }
    };

    return (
        <AdminSection title={v.ADMIN_REQUESTS_TITLE}>
            <View style={styles.actions}>
                {filters.map(([id, label, count]) => (
                    <AdminButton
                        key={id}
                        selected={filter === id}
                        disabled={!!reviewing}
                        label={
                            count === undefined
                                ? label
                                : `${label} · ${count.toLocaleString(lang)}`
                        }
                        onPress={() => {
                            if (id === filter) return;
                            setFilter(id);
                            setError(undefined);
                            setPage(0);
                        }}
                    />
                ))}
            </View>
            {error && (
                <Text accessibilityLiveRegion="polite" style={styles.error}>
                    {error}
                </Text>
            )}
            {requests.loading ? (
                <AdminFeedback loading />
            ) : requests.error ? (
                <AdminFeedback
                    message={v.EDIT_METADATA_ERROR}
                    retry={() => void requests.refresh()}
                />
            ) : !rows.length ? (
                <AdminFeedback message={v.ADMIN_REQUESTS_EMPTY} />
            ) : (
                rows.slice(0, PAGE_SIZE).map((request) => (
                    <View key={request.publicId} style={styles.card}>
                        <View style={styles.row}>
                            <Text style={[styles.strong, styles.grow]}>
                                {v[types[request.requestType]]}
                            </Text>
                            <Text
                                style={[
                                    styles.detail,
                                    request.status === "PENDING" &&
                                        styles.warning,
                                ]}
                            >
                                {v[labels[request.status]]}
                            </Text>
                        </View>
                        <Text style={styles.detail}>
                            {request.userName ?? v.UNKNOWN_USER} ·{" "}
                            {new Date(request.dateAdded).toLocaleString(lang)}
                        </Text>
                        {request.mediaPublicId && (
                            <Text selectable style={styles.detail}>
                                {request.mediaPublicId}
                            </Text>
                        )}
                        {request.requestType === "LYRICS" &&
                        request.mediaPublicId ? (
                            <AdminLyricsProposal
                                request={request}
                                mediaPublicId={request.mediaPublicId}
                            />
                        ) : (
                            <View>
                                <Text style={styles.detail}>
                                    {v.ADMIN_PROPOSED_CHANGE}
                                </Text>
                                <Text selectable style={styles.text}>
                                    {request.proposedValue}
                                </Text>
                            </View>
                        )}
                        {request.comment && (
                            <View>
                                <Text style={styles.detail}>
                                    {v.ADMIN_USER_COMMENT}
                                </Text>
                                <Text style={styles.text}>
                                    {request.comment}
                                </Text>
                            </View>
                        )}
                        {request.reviewComment && (
                            <View>
                                <Text style={styles.detail}>
                                    {v.ADMIN_REVIEW_NOTE}
                                </Text>
                                <Text style={styles.text}>
                                    {request.reviewComment}
                                </Text>
                            </View>
                        )}
                        {request.status === "PENDING" && (
                            <View style={styles.actions}>
                                <AdminButton
                                    label={v.ADMIN_ACCEPT}
                                    icon={Check}
                                    primary
                                    disabled={!!reviewing}
                                    busy={
                                        reviewing?.id === request.publicId &&
                                        reviewing.status === "ACCEPTED"
                                    }
                                    onPress={() =>
                                        void review(
                                            request.publicId,
                                            "ACCEPTED"
                                        )
                                    }
                                />
                                <AdminButton
                                    label={v.ADMIN_REJECT}
                                    icon={X}
                                    disabled={!!reviewing}
                                    busy={
                                        reviewing?.id === request.publicId &&
                                        reviewing.status === "REJECTED"
                                    }
                                    onPress={() =>
                                        void review(
                                            request.publicId,
                                            "REJECTED"
                                        )
                                    }
                                />
                            </View>
                        )}
                    </View>
                ))
            )}
            {(page > 0 || rows.length > PAGE_SIZE) && (
                <View style={styles.actions}>
                    <AdminButton
                        label={v.DOWNLOADER_PREVIOUS_PAGE}
                        disabled={page === 0 || !!reviewing}
                        onPress={() => setPage((value) => value - 1)}
                    />
                    <AdminButton
                        label={v.DOWNLOADER_NEXT_PAGE}
                        disabled={rows.length <= PAGE_SIZE || !!reviewing}
                        onPress={() => setPage((value) => value + 1)}
                    />
                </View>
            )}
        </AdminSection>
    );
}
