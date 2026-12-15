import { useState } from "react";
import type { RequestLogRouteStats, Vocabulary } from "@rockit/shared";
import { useDesignTheme } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Text, View } from "react-native";
import { Http } from "@/lib/http";
import { useVocabulary } from "@/lib/vocabulary";
import {
    AdminButton,
    AdminFeedback,
    AdminSection,
    useAdminStyles,
} from "@/components/Admin/AdminControls";

const fields = {
    count: "ADMIN_COUNT",
    avgTimeMs: "ADMIN_AVG_TIME",
    minTimeMs: "ADMIN_MIN",
    maxTimeMs: "ADMIN_MAX",
} as const satisfies Partial<
    Record<keyof RequestLogRouteStats, keyof Vocabulary>
>;

export default function AdminStats() {
    const { vocabulary: v, lang } = useVocabulary();
    const styles = useAdminStyles();
    const [sort, setSort] = useState<{
        field: keyof typeof fields;
        ascending: boolean;
    }>({ field: "count", ascending: false });
    const [limit, setLimit] = useState(10);
    const resource = useAsyncResource(async () => {
        const result = await Http.getRequestLogStats();
        if (!result.isOk()) throw new Error(result.message);
        return result.result;
    });
    const stats = resource.data;
    const count = new Intl.NumberFormat(lang);
    const time = new Intl.NumberFormat(lang, {
        style: "unit",
        unit: "millisecond",
        maximumFractionDigits: 0,
    });
    const duration = (ms: number) => time.format(ms);

    return (
        <AdminSection title={v.ADMIN_REQUEST_LOG_STATS}>
            {resource.loading ? (
                <AdminFeedback loading />
            ) : !stats ? (
                <AdminFeedback
                    message={v.ADMIN_FAILED_TO_LOAD_STATS}
                    retry={() => void resource.refresh()}
                />
            ) : !stats.totalRequests ? (
                <AdminFeedback message={v.ADMIN_NO_DATA_YET} />
            ) : (
                <>
                    <View style={[styles.card, styles.actions]}>
                        {[
                            [
                                v.ADMIN_TOTAL_REQUESTS,
                                count.format(stats.totalRequests),
                            ],
                            [
                                v.ADMIN_AVG_RESPONSE_TIME,
                                duration(stats.averageTimeMs),
                            ],
                            [
                                v.ADMIN_P95_LATENCY,
                                duration(stats.latencyPercentiles.p95Ms),
                            ],
                            [
                                v.ADMIN_P99,
                                duration(stats.latencyPercentiles.p99Ms),
                            ],
                        ].map(([label, value]) => (
                            <View
                                key={label}
                                style={{ flexBasis: "45%", flexGrow: 1 }}
                            >
                                <Text style={styles.detail}>{label}</Text>
                                <Text style={styles.heading}>{value}</Text>
                            </View>
                        ))}
                    </View>
                    <BarChart
                        title={v.ADMIN_REQUESTS_OVER_TIME}
                        values={stats.timeSeries
                            .slice(-24)
                            .map(({ timestamp, count: value }) => ({
                                label: new Date(timestamp).toLocaleString(lang),
                                value,
                            }))}
                    />
                    <BarChart
                        title={v.ADMIN_HOURLY_ACTIVITY}
                        values={stats.hourlyStats.map(
                            ({ hour, count: value }) => ({
                                label: `${hour}:00`,
                                value,
                            })
                        )}
                    />
                    <AdminSection title={v.ADMIN_TOP_ROUTES}>
                        <View style={styles.actions}>
                            {(
                                Object.keys(fields) as (keyof typeof fields)[]
                            ).map((field) => (
                                <AdminButton
                                    key={field}
                                    label={
                                        v[fields[field]] +
                                        (sort.field === field
                                            ? sort.ascending
                                                ? " ↑"
                                                : " ↓"
                                            : "")
                                    }
                                    selected={sort.field === field}
                                    onPress={() =>
                                        setSort((before) => ({
                                            field,
                                            ascending:
                                                before.field === field &&
                                                !before.ascending,
                                        }))
                                    }
                                />
                            ))}
                        </View>
                        {[...stats.routeStats]
                            .sort(
                                (a, b) =>
                                    (a[sort.field] - b[sort.field]) *
                                    (sort.ascending ? 1 : -1)
                            )
                            .slice(0, limit)
                            .map((route) => (
                                <View
                                    key={`${route.method}:${route.normalizedRoute}`}
                                    style={styles.card}
                                >
                                    <Text style={styles.strong}>
                                        {route.normalizedRoute}
                                    </Text>
                                    <Text style={styles.muted}>
                                        {route.method} ·{" "}
                                        {count.format(route.count)}
                                    </Text>
                                    <Text style={styles.detail}>
                                        {v.ADMIN_AVG_TIME}{" "}
                                        {duration(route.avgTimeMs)} ·{" "}
                                        {v.ADMIN_MIN}{" "}
                                        {duration(route.minTimeMs)} ·{" "}
                                        {v.ADMIN_MAX}{" "}
                                        {duration(route.maxTimeMs)}
                                    </Text>
                                </View>
                            ))}
                        {stats.routeStats.length > limit && (
                            <AdminButton
                                label={v.SEARCH_LOAD_MORE}
                                onPress={() => setLimit((value) => value + 10)}
                            />
                        )}
                    </AdminSection>
                    <StatsBreakdown
                        title={v.ADMIN_RESPONSE_CODES}
                        rows={stats.codeDistribution.map(
                            ({ code, count: value }) => [
                                String(code),
                                count.format(value),
                            ]
                        )}
                    />
                    <StatsBreakdown
                        title={v.ADMIN_HTTP_METHODS}
                        rows={stats.methodDistribution.map(
                            ({ method, count: value }) => [
                                method,
                                count.format(value),
                            ]
                        )}
                    />
                    <StatsBreakdown
                        title={v.ADMIN_USER_ACTIVITY}
                        rows={stats.userActivity.map(
                            ({ username, requestCount: value }) => [
                                username ?? v.ADMIN_ANONYMOUS,
                                count.format(value),
                            ]
                        )}
                    />
                    <StatsBreakdown
                        title={v.ADMIN_TOP_IPS}
                        rows={stats.topIps.map(({ ip, count: value }) => [
                            ip,
                            count.format(value),
                        ])}
                    />
                </>
            )}
        </AdminSection>
    );
}

function BarChart({
    title,
    values,
}: {
    title: string;
    values: { label: string; value: number }[];
}) {
    const styles = useAdminStyles();
    const theme = useDesignTheme();
    if (!values.length) return null;
    const maximum = Math.max(1, ...values.map(({ value }) => value));
    return (
        <View style={styles.card}>
            <Text style={styles.strong}>{title}</Text>
            <View
                accessible
                accessibilityLabel={values
                    .map(({ label, value }) => `${label}: ${value}`)
                    .join(", ")}
                style={{
                    height: 64,
                    flexDirection: "row",
                    alignItems: "flex-end",
                    gap: 2,
                }}
            >
                {values.map(({ label, value }) => (
                    <View
                        key={label}
                        style={{
                            flex: 1,
                            height: `${(value / maximum) * 100}%`,
                            backgroundColor: theme.colors.primary,
                            borderTopLeftRadius: 2,
                            borderTopRightRadius: 2,
                        }}
                    />
                ))}
            </View>
        </View>
    );
}

function StatsBreakdown({
    title,
    rows,
}: {
    title: string;
    rows: [string, string][];
}) {
    const styles = useAdminStyles();
    if (!rows.length) return null;
    return (
        <View style={styles.card}>
            <Text style={styles.strong}>{title}</Text>
            {rows.map(([label, value], index) => (
                <View key={`${label}:${index}`} style={styles.row}>
                    <Text style={[styles.text, styles.grow]}>{label}</Text>
                    <Text style={styles.detail}>{value}</Text>
                </View>
            ))}
        </View>
    );
}
