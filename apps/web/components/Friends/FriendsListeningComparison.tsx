"use client";

import { useState, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import {
    formatFriendListeningMinutes,
    formatFriendListeningPoint,
    friendListeningPeriods,
    listeningPeriodLabels,
    type Friend,
    type FriendListeningPoint,
    type FriendListeningSummary,
} from "@rockit/shared";
import { useAsyncResource } from "@rockit/ui/headless/useAsyncResource";
import { Music2 } from "lucide-react";
import {
    CartesianGrid,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from "recharts";
import { Http } from "@/lib/api/browser";
import styles from "@/components/Friends/Friends.module.css";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

const SELF_COLOR = "var(--theme-social-tint)";
const FRIEND_COLOR = "var(--theme-info)";
const GRID_COLOR = "var(--theme-border-subtle)";

function Trend({
    points,
    friendName,
    sixHour,
}: {
    points: FriendListeningPoint[];
    friendName: string;
    sixHour: boolean;
}): JSX.Element {
    const v = useVocabulary();
    const lang = useLanguage();
    const rows = points.map((point) => ({
        ...point,
        time: Date.parse(point.start),
    }));
    const ticks = Array.from(
        { length: Math.min(7, rows.length) },
        (_, i) =>
            rows[
                Math.round(
                    (i * (rows.length - 1)) /
                        Math.max(1, Math.min(6, rows.length - 1))
                )
            ].time
    );
    const formatter = new Intl.DateTimeFormat(lang, {
        timeZone: "UTC",
        month: "short",
        day: "numeric",
    });
    return (
        <div className={styles.comparisonChart} aria-label={v.STATS_TIMELINE}>
            <ResponsiveContainer width="100%" height="100%">
                <LineChart
                    data={rows}
                    margin={{ top: 12, right: 12, bottom: 4, left: 0 }}
                    accessibilityLayer
                >
                    <CartesianGrid vertical={false} stroke={GRID_COLOR} />
                    <XAxis
                        dataKey="time"
                        type="number"
                        domain={["dataMin", "dataMax"]}
                        ticks={ticks}
                        tickFormatter={(value: number) =>
                            formatter.format(value)
                        }
                        tickMargin={7}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11 }}
                    />
                    <YAxis
                        width={47}
                        minTickGap={24}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11 }}
                        tickFormatter={(value: number) =>
                            formatFriendListeningMinutes(value, lang, v)
                        }
                    />
                    <Tooltip
                        cursor={{
                            stroke: "var(--theme-muted-foreground)",
                            strokeDasharray: "3 3",
                        }}
                        content={({ active, payload }) => {
                            const entry = payload?.[0]?.payload as
                                FriendListeningPoint | undefined;
                            if (!active || !entry) return null;
                            return (
                                <div
                                    className={styles.comparisonTooltip}
                                    data-testid="friends-comparison-tooltip"
                                >
                                    <strong>
                                        {formatFriendListeningPoint(
                                            entry,
                                            lang
                                        )}
                                    </strong>
                                    <span style={{ color: SELF_COLOR }}>
                                        {v.SOCIAL_YOU} ·{" "}
                                        {formatFriendListeningMinutes(
                                            entry.myMinutes,
                                            lang,
                                            v
                                        )}
                                    </span>
                                    <span style={{ color: FRIEND_COLOR }}>
                                        {friendName} ·{" "}
                                        {formatFriendListeningMinutes(
                                            entry.friendMinutes,
                                            lang,
                                            v
                                        )}
                                    </span>
                                </div>
                            );
                        }}
                    />
                    <Line
                        name={v.SOCIAL_YOU}
                        dataKey="myMinutes"
                        type="linear"
                        stroke={SELF_COLOR}
                        strokeWidth={2}
                        dot={
                            sixHour
                                ? false
                                : rows.length < 35
                                  ? { r: 2 }
                                  : false
                        }
                        isAnimationActive={false}
                        activeDot={{ r: 4 }}
                    />
                    <Line
                        name={friendName}
                        dataKey="friendMinutes"
                        type="linear"
                        stroke={FRIEND_COLOR}
                        strokeWidth={2}
                        dot={
                            sixHour
                                ? false
                                : rows.length < 35
                                  ? { r: 2 }
                                  : false
                        }
                        isAnimationActive={false}
                        activeDot={{ r: 4 }}
                    />
                </LineChart>
            </ResponsiveContainer>
        </div>
    );
}

function TopSongs({
    summary,
    name,
}: {
    summary: FriendListeningSummary;
    name: string;
}): JSX.Element {
    const v = useVocabulary();
    const lang = useLanguage();
    const { sharingManager } = useRuntimeServices();
    return (
        <div className={styles.comparisonTop}>
            <h4>{name}</h4>
            {summary.topSongs.length === 0 && (
                <p className={styles.quietMessage}>{v.STATS_PERIOD_EMPTY}</p>
            )}
            {summary.topSongs.map((song) => (
                <div
                    key={song.publicId}
                    className={`play-target ${styles.comparisonSong}`}
                >
                    <button
                        type="button"
                        aria-label={`${v.PLAY}: ${song.name}`}
                        onClick={() => {
                            if (!toggleCurrent(song.publicId))
                                void sharingManager.playSharedMedia(
                                    song.publicId
                                );
                        }}
                    >
                        <PlaybackArt chip id={song.publicId}>
                            <span className={styles.liveCover} aria-hidden>
                                {song.imageUrl ? (
                                    <Image
                                        src={song.imageUrl}
                                        alt=""
                                        width={42}
                                        height={42}
                                    />
                                ) : (
                                    <Music2 size={16} aria-hidden />
                                )}
                            </span>
                        </PlaybackArt>
                    </button>
                    <Link href={song.href} className={styles.liveCopy}>
                        <strong>{song.name}</strong>
                        <small>
                            {song.subtitle ? `${song.subtitle} · ` : ""}
                            {formatFriendListeningMinutes(
                                song.value / 60000,
                                lang,
                                v
                            )}
                        </small>
                    </Link>
                </div>
            ))}
        </div>
    );
}

export default function FriendsListeningComparison({
    friends,
}: {
    friends: Friend[];
}): JSX.Element | null {
    const v = useVocabulary();
    const lang = useLanguage();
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
    const format = (value: number): string =>
        formatFriendListeningMinutes(value, lang, v);
    const bestMonth = (side: FriendListeningSummary): string =>
        side.bestMonth
            ? `${date.format(new Date(side.bestMonth))} · ${format(side.bestMonthMinutes)}`
            : "—";

    return (
        <section
            className={styles.comparison}
            aria-labelledby="friends-comparison-title"
            aria-busy={request.loading}
        >
            <div className={styles.comparisonHeader}>
                <h2
                    className={styles.sectionTitle}
                    id="friends-comparison-title"
                >
                    {v.FRIENDS_COMPARE_PROGRESS}
                </h2>
                <div className={styles.comparisonFilters}>
                    <select
                        aria-label={v.FRIENDS_COMPARE_CHOOSE}
                        value={chosen.publicId}
                        onChange={(event) => setSelection(event.target.value)}
                    >
                        {friends.map((friend) => (
                            <option
                                key={friend.publicId}
                                value={friend.publicId}
                            >
                                {friend.username}
                            </option>
                        ))}
                    </select>
                    <div className={styles.comparisonPeriods}>
                        {friendListeningPeriods.map((value) => (
                            <button
                                type="button"
                                key={value}
                                aria-pressed={period === value}
                                onClick={() => setPeriod(value)}
                            >
                                {labels[value]}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            {request.loading && (
                <div
                    className={`skeleton ${styles.comparisonChart}`}
                    aria-label={v.SEARCH_LOADING}
                />
            )}
            {request.error && (
                <div role="alert" className={styles.error}>
                    <p>{v.ERROR}</p>
                    <button onClick={() => void request.refresh()}>
                        {v.RETRY}
                    </button>
                </div>
            )}
            {data && (
                <div className={styles.comparisonGrid}>
                    <div className={styles.comparisonTrend}>
                        <div className={styles.comparisonHeading}>
                            <h3>{v.SOCIAL_PROFILE_HOURS}</h3>
                            <small>
                                {period === "7d"
                                    ? v.FRIENDS_CHART_SIX_HOURS
                                    : period === "30d"
                                      ? v.FRIENDS_CHART_DAILY
                                      : v.FRIENDS_CHART_SAMPLE}
                            </small>
                        </div>
                        <div className={styles.comparisonTotals}>
                            <div>
                                <small style={{ color: SELF_COLOR }}>
                                    {v.SOCIAL_YOU}
                                </small>
                                <strong>{format(data.mine.minutes)}</strong>
                            </div>
                            <div>
                                <small style={{ color: FRIEND_COLOR }}>
                                    {chosen.username}
                                </small>
                                <strong>{format(data.friend.minutes)}</strong>
                            </div>
                        </div>
                        {data.mine.minutes > 0 || data.friend.minutes > 0 ? (
                            <Trend
                                points={data.points}
                                friendName={chosen.username}
                                sixHour={period === "7d"}
                            />
                        ) : (
                            <p className={styles.quietMessage}>
                                {v.STATS_PERIOD_EMPTY}
                            </p>
                        )}
                        <dl className={styles.comparisonRecords}>
                            <div>
                                <dt>{v.SOCIAL_STREAK}</dt>
                                <dd>
                                    {data.mine.currentStreak} ·{" "}
                                    {data.friend.currentStreak}
                                </dd>
                            </div>
                            <div>
                                <dt>{v.STATS_BEST_STREAK}</dt>
                                <dd>
                                    {data.mine.longestStreak} ·{" "}
                                    {data.friend.longestStreak}
                                </dd>
                            </div>
                            <div>
                                <dt>{v.FRIENDS_BEST_LISTENING_MONTH}</dt>
                                <dd>
                                    {bestMonth(data.mine)} /{" "}
                                    {bestMonth(data.friend)}
                                </dd>
                            </div>
                        </dl>
                    </div>
                    <section className={styles.comparisonRankings}>
                        <h3>{v.TOP_SONGS}</h3>
                        <div className={styles.comparisonTopGrid}>
                            <TopSongs summary={data.mine} name={v.SOCIAL_YOU} />
                            <TopSongs
                                summary={data.friend}
                                name={chosen.username}
                            />
                        </div>
                    </section>
                </div>
            )}
        </section>
    );
}
