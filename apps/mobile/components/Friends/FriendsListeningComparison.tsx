import { useState } from "react";
import {
    formatFriendListeningMinutes,
    formatFriendListeningPoint,
    friendListeningPeriods,
    listeningPeriodLabels,
    type Friend,
    type FriendListeningPoint,
    type FriendListeningSummary,
} from "@rockit/shared";
import { useDesignTheme, useThemedStyles, type DesignTheme } from "@rockit/ui";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import { Http } from "@/lib/http";
import { usePlayerServices } from "@/lib/PlayerContext";
import { useTypedRouter } from "@/lib/useTypedRouter";
import { useVocabulary } from "@/lib/vocabulary";
import { ChipArtwork, toggleCurrent } from "@/components/Media/Playback";

const CHART_HEIGHT = 170;
const CHART_PADDING = 8;

function ListeningTrend({
    points,
    friendName,
}: {
    points: FriendListeningPoint[];
    friendName: string;
}) {
    const { vocabulary: v, lang } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const [width, setWidth] = useState(0);
    const [index, setIndex] = useState<number>();
    const plotWidth = Math.max(0, width - CHART_PADDING * 2);
    const timestamps = points.map((point) => Date.parse(point.start));
    const first = timestamps[0] ?? 0;
    const timeSpan = Math.max(1, (timestamps.at(-1) ?? first) - first);
    const high = Math.max(
        1,
        ...points.flatMap(({ myMinutes, friendMinutes }) => [
            myMinutes,
            friendMinutes,
        ])
    );
    const x = (i: number) =>
        CHART_PADDING + plotWidth * ((timestamps[i] - first) / timeSpan);
    const y = (minutes: number) =>
        CHART_HEIGHT -
        CHART_PADDING -
        (minutes / high) * (CHART_HEIGHT - CHART_PADDING * 2);
    const active = index === undefined ? undefined : points[index];
    const currentLabel = active
        ? formatFriendListeningPoint(active, lang)
        : v.STATS_TIMELINE;
    return (
        <View>
            <Pressable
                style={styles.chart}
                accessibilityRole="adjustable"
                accessibilityLabel={v.STATS_TIMELINE}
                accessibilityValue={
                    active
                        ? {
                              text: `${currentLabel} · ${v.SOCIAL_YOU} ${formatFriendListeningMinutes(active.myMinutes, lang, v)} · ${friendName} ${formatFriendListeningMinutes(active.friendMinutes, lang, v)}`,
                          }
                        : undefined
                }
                accessibilityActions={[
                    { name: "increment" },
                    { name: "decrement" },
                ]}
                onAccessibilityAction={({ nativeEvent }) => {
                    const step =
                        nativeEvent.actionName === "increment" ? 1 : -1;
                    setIndex((previous) =>
                        Math.min(
                            points.length - 1,
                            Math.max(0, (previous ?? -1) + step)
                        )
                    );
                }}
                onLayout={({ nativeEvent }) =>
                    setWidth(nativeEvent.layout.width)
                }
                onPress={({ nativeEvent }) => {
                    const position = nativeEvent.locationX;
                    setIndex(
                        timestamps.reduce(
                            (closest, _, i) =>
                                Math.abs(x(i) - position) <
                                Math.abs(x(closest) - position)
                                    ? i
                                    : closest,
                            0
                        )
                    );
                }}
            >
                <View pointerEvents="none">
                    <Svg width={width} height={CHART_HEIGHT}>
                        {[0, 0.33, 0.66, 1].map((fraction) => (
                            <Line
                                key={fraction}
                                x1={CHART_PADDING}
                                x2={width - CHART_PADDING}
                                y1={y(high * fraction)}
                                y2={y(high * fraction)}
                                stroke={theme.colors["border-subtle"]}
                            />
                        ))}
                        {(["myMinutes", "friendMinutes"] as const).map(
                            (field) => (
                                <Polyline
                                    key={field}
                                    points={points
                                        .map(
                                            (point, i) =>
                                                `${x(i)},${y(point[field])}`
                                        )
                                        .join(" ")}
                                    stroke={
                                        field === "myMinutes"
                                            ? theme.colors["social-tint"]
                                            : theme.colors.info
                                    }
                                    strokeWidth={2}
                                    fill="none"
                                    strokeLinejoin="round"
                                />
                            )
                        )}
                        {active && index !== undefined && (
                            <>
                                <Line
                                    x1={x(index)}
                                    x2={x(index)}
                                    y1={0}
                                    y2={CHART_HEIGHT}
                                    stroke={theme.colors["muted-foreground"]}
                                    strokeDasharray="3 3"
                                />
                                <Circle
                                    cx={x(index)}
                                    cy={y(active.myMinutes)}
                                    r={4}
                                    fill={theme.colors["social-tint"]}
                                />
                                <Circle
                                    cx={x(index)}
                                    cy={y(active.friendMinutes)}
                                    r={4}
                                    fill={theme.colors.info}
                                />
                            </>
                        )}
                    </Svg>
                </View>
            </Pressable>
            {active ? (
                <View style={styles.readout}>
                    <Text style={styles.label}>{currentLabel}</Text>
                    <Text style={styles.text}>
                        {v.SOCIAL_YOU} ·{" "}
                        {formatFriendListeningMinutes(
                            active.myMinutes,
                            lang,
                            v
                        )}
                        {"   "}
                        {friendName} ·{" "}
                        {formatFriendListeningMinutes(
                            active.friendMinutes,
                            lang,
                            v
                        )}
                    </Text>
                </View>
            ) : null}
        </View>
    );
}

function ComparisonSongs({
    summary,
    name,
}: {
    summary: FriendListeningSummary;
    name: string;
}) {
    const { vocabulary: v, lang } = useVocabulary();
    const styles = useThemedStyles(createStyles);
    const { push } = useTypedRouter();
    const { sharingManager } = usePlayerServices();
    return (
        <View style={styles.songList}>
            <Text style={styles.subheading}>{name}</Text>
            {summary.topSongs.length === 0 && (
                <Text style={styles.label}>{v.STATS_PERIOD_EMPTY}</Text>
            )}
            {summary.topSongs.map((song) => (
                <View key={song.publicId} style={styles.song}>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${v.PLAY}: ${song.name}`}
                        onPress={() => {
                            if (!toggleCurrent(song.publicId))
                                void sharingManager.playSharedMedia(
                                    song.publicId
                                );
                        }}
                    >
                        <ChipArtwork
                            id={song.publicId}
                            uri={song.imageUrl}
                            name={song.name}
                        />
                    </Pressable>
                    <Pressable
                        accessibilityRole="link"
                        onPress={() => push(song.href)}
                        style={styles.songCopy}
                    >
                        <Text numberOfLines={1} style={styles.text}>
                            {song.name}
                        </Text>
                        <Text numberOfLines={1} style={styles.label}>
                            {song.subtitle ? `${song.subtitle} · ` : ""}
                            {formatFriendListeningMinutes(
                                song.value / 60000,
                                lang,
                                v
                            )}
                        </Text>
                    </Pressable>
                </View>
            ))}
        </View>
    );
}

export default function FriendsListeningComparison({
    friends,
}: {
    friends: Friend[];
}) {
    const { vocabulary: v, lang } = useVocabulary();
    const theme = useDesignTheme();
    const styles = useThemedStyles(createStyles);
    const [selection, setSelection] = useState("");
    const [period, setPeriod] =
        useState<(typeof friendListeningPeriods)[number]>("7d");
    const chosen =
        friends.find((friend) => friend.publicId === selection) ?? friends[0];
    const request = useAsyncResource(
        async () => {
            if (!chosen) return undefined;
            const response = await Http.getFriendListeningComparison(
                chosen.publicId,
                period
            );
            if (!response.isOk()) throw new Error(response.message);
            return response.result;
        },
        `${chosen?.publicId ?? ""}:${period}`,
        Boolean(chosen)
    );
    if (!chosen) return null;
    const data = request.data;
    const labels = listeningPeriodLabels(v);
    const date = new Intl.DateTimeFormat(lang, {
        timeZone: "UTC",
        month: "short",
        year: "numeric",
    });
    const record = (side: FriendListeningSummary) =>
        side.bestMonth
            ? `${date.format(new Date(side.bestMonth))} · ${formatFriendListeningMinutes(side.bestMonthMinutes, lang, v)}`
            : "—";

    return (
        <View style={styles.panel}>
            <Text accessibilityRole="header" style={styles.heading}>
                {v.FRIENDS_COMPARE_PROGRESS}
            </Text>
            <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.chips}
                accessibilityLabel={v.FRIENDS_COMPARE_CHOOSE}
            >
                {friends.map((friend) => (
                    <Pressable
                        key={friend.publicId}
                        accessibilityRole="button"
                        accessibilityState={{
                            selected: friend.publicId === chosen.publicId,
                        }}
                        onPress={() => setSelection(friend.publicId)}
                        style={[
                            styles.chip,
                            friend.publicId === chosen.publicId &&
                                styles.selected,
                        ]}
                    >
                        <Text numberOfLines={1} style={styles.text}>
                            {friend.username}
                        </Text>
                    </Pressable>
                ))}
            </ScrollView>
            <View style={styles.chips}>
                {friendListeningPeriods.map((value) => (
                    <Pressable
                        key={value}
                        accessibilityRole="button"
                        accessibilityState={{ selected: period === value }}
                        onPress={() => setPeriod(value)}
                        style={[
                            styles.chip,
                            period === value && styles.selected,
                        ]}
                    >
                        <Text style={styles.label}>{labels[value]}</Text>
                    </Pressable>
                ))}
            </View>
            {request.loading && (
                <Text style={styles.label}>{v.MOBILE_LOADING}</Text>
            )}
            {request.error && (
                <Pressable
                    accessibilityRole="button"
                    onPress={() => void request.refresh()}
                >
                    <Text style={styles.text}>
                        {v.ERROR} · {v.RETRY}
                    </Text>
                </Pressable>
            )}
            {data && (
                <>
                    <Text accessibilityRole="header" style={styles.subheading}>
                        {v.SOCIAL_PROFILE_HOURS}
                    </Text>
                    <View style={styles.totals}>
                        <View>
                            <Text
                                style={{ color: theme.colors["social-tint"] }}
                            >
                                {v.SOCIAL_YOU}
                            </Text>
                            <Text style={styles.heading}>
                                {formatFriendListeningMinutes(
                                    data.mine.minutes,
                                    lang,
                                    v
                                )}
                            </Text>
                        </View>
                        <View>
                            <Text style={{ color: theme.colors.info }}>
                                {chosen.username}
                            </Text>
                            <Text style={styles.heading}>
                                {formatFriendListeningMinutes(
                                    data.friend.minutes,
                                    lang,
                                    v
                                )}
                            </Text>
                        </View>
                    </View>
                    <Text style={styles.label}>
                        {period === "7d"
                            ? v.FRIENDS_CHART_SIX_HOURS
                            : period === "30d"
                              ? v.FRIENDS_CHART_DAILY
                              : v.FRIENDS_CHART_SAMPLE}
                    </Text>
                    {data.mine.minutes || data.friend.minutes ? (
                        <ListeningTrend
                            key={`${chosen.publicId}:${period}`}
                            points={data.points}
                            friendName={chosen.username}
                        />
                    ) : (
                        <Text style={styles.label}>{v.STATS_PERIOD_EMPTY}</Text>
                    )}
                    {[
                        [
                            v.SOCIAL_STREAK,
                            `${data.mine.currentStreak} · ${data.friend.currentStreak}`,
                        ],
                        [
                            v.STATS_BEST_STREAK,
                            `${data.mine.longestStreak} · ${data.friend.longestStreak}`,
                        ],
                        [
                            v.FRIENDS_BEST_LISTENING_MONTH,
                            `${record(data.mine)} / ${record(data.friend)}`,
                        ],
                    ].map(([label, value]) => (
                        <View key={label}>
                            <Text style={styles.label}>{label}</Text>
                            <Text style={styles.text}>{value}</Text>
                        </View>
                    ))}
                    <Text accessibilityRole="header" style={styles.subheading}>
                        {v.TOP_SONGS}
                    </Text>
                    <View style={styles.ranks}>
                        <ComparisonSongs
                            name={v.SOCIAL_YOU}
                            summary={data.mine}
                        />
                        <ComparisonSongs
                            name={chosen.username}
                            summary={data.friend}
                        />
                    </View>
                </>
            )}
        </View>
    );
}

const createStyles = (theme: DesignTheme) =>
    StyleSheet.create({
        panel: {
            padding: theme.spacing.md,
            marginVertical: theme.spacing.lg,
            borderRadius: theme.radius.lg,
            backgroundColor: theme.colors["surface-raised"],
            gap: theme.spacing.sm,
        },
        heading: {
            fontSize: theme.typography.title,
            fontWeight: "700",
            color: theme.colors["foreground-strong"],
        },
        subheading: {
            fontSize: theme.typography.label,
            fontWeight: "600",
            color: theme.colors["foreground-strong"],
        },
        text: {
            fontSize: theme.typography.body,
            color: theme.colors.foreground,
        },
        label: {
            fontSize: theme.typography.caption,
            color: theme.colors["muted-foreground"],
        },
        chips: {
            flexDirection: "row",
            gap: theme.spacing.xs,
            flexWrap: "wrap",
        },
        chip: {
            justifyContent: "center",
            minHeight: theme.layout.touchTarget,
            maxWidth: 175,
            paddingHorizontal: theme.spacing.sm,
            backgroundColor: theme.colors.secondary,
            borderRadius: theme.radius.md,
        },
        selected: { borderWidth: 1, borderColor: theme.colors["social-tint"] },
        chart: { height: CHART_HEIGHT, width: "100%" },
        totals: {
            flexDirection: "row",
            flexWrap: "wrap",
            gap: theme.spacing.lg,
        },
        readout: {
            borderBottomWidth: 1,
            borderColor: theme.colors["border-subtle"],
            paddingBottom: theme.spacing.sm,
        },
        ranks: { flexDirection: "row", gap: theme.spacing.sm },
        songList: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
        song: {
            flexDirection: "row",
            alignItems: "center",
            borderRadius: theme.radius.md,
            padding: theme.spacing.xs,
            gap: theme.spacing.xs,
            backgroundColor: theme.colors.secondary,
        },
        songCopy: { flex: 1, minWidth: 0 },
    });
