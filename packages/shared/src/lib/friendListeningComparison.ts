import type { FriendListeningPoint } from "@/dto";
import type { Vocabulary } from "@/models/types/vocabulary";

export const friendListeningPeriods = ["7d", "30d", "1y"] as const;

export function listeningPeriodLabels(
    v: Vocabulary
): Record<(typeof friendListeningPeriods)[number], string> {
    return {
        "7d": v.MOBILE_STATS_WEEK,
        "30d": v.MOBILE_STATS_MONTH,
        "1y": v.MOBILE_STATS_YEAR,
    };
}

export function formatFriendListeningMinutes(
    minutes: number,
    language: string,
    v: Vocabulary
): string {
    if (minutes > 0 && minutes < 1)
        return v.TIME_MINUTES.replace(
            "{n}",
            new Intl.NumberFormat(language, {
                maximumFractionDigits: 1,
                minimumFractionDigits: 1,
            }).format(minutes)
        );
    const total = Math.round(minutes);
    const format = new Intl.NumberFormat(language);
    const hours = Math.floor(total / 60);
    const remainder = total % 60;
    const hourLabel = v.TIME_HOURS.replace("{n}", format.format(hours));
    const minuteLabel = v.TIME_MINUTES.replace("{n}", format.format(remainder));
    if (!hours) return minuteLabel;
    return remainder ? `${hourLabel} ${minuteLabel}` : hourLabel;
}

export function formatFriendListeningPoint(
    point: FriendListeningPoint,
    language: string
): string {
    const start = new Date(point.start);
    const end = new Date(point.end);
    const day = new Intl.DateTimeFormat(language, {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
    }).format(start);
    if (end.getTime() - start.getTime() >= 86400000) return day;
    const hour = new Intl.DateTimeFormat(language, {
        timeZone: "UTC",
        hour: "2-digit",
        minute: "2-digit",
    });
    return `${day} · ${hour.format(start)} – ${hour.format(end)} UTC`;
}
