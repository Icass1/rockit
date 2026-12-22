"use client";

import { useEffect, useId, useRef, useState, type JSX } from "react";
import Image from "next/image";
import {
    ChevronLeft,
    ChevronRight,
    Heart,
    ListPlus,
    Music2,
    Share2,
} from "lucide-react";
import type { FriendActivity } from "@/models/interfaces";
import { rockIt } from "@/lib/rockit/rockIt";
import styles from "@/components/Friends/Friends.module.css";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import { PlaybackArt, toggleCurrent } from "@/components/ui/Playback/Playback";

function timeAgo(date: string, now: string, units: string[]): string {
    const minutes = Math.max(
        0,
        Math.floor((Date.now() - new Date(date).getTime()) / 60000)
    );
    if (!Number.isFinite(minutes) || minutes < 1) return now;
    const index = minutes < 60 ? 0 : minutes < 1440 ? 1 : 2;
    const count =
        index === 0
            ? minutes
            : index === 1
              ? Math.floor(minutes / 60)
              : Math.floor(minutes / 1440);
    return units[index].replace("{count}", String(count));
}

function ActivitySleeve({ item }: { item: FriendActivity }): JSX.Element {
    const { sharingManager } = useRuntimeServices();
    const v = useVocabulary();
    const [busy, setBusy] = useState(false);
    const [failedImage, setFailedImage] = useState<string | null>(null);
    const [failedAvatar, setFailedAvatar] = useState<string | null>(null);
    const play = async (): Promise<void> => {
        setBusy(true);
        try {
            await sharingManager.playSharedMedia(item.mediaPublicId);
        } finally {
            setBusy(false);
        }
    };
    return (
        <article className={`play-target ${styles.listenRow}`}>
            <button
                type="button"
                className={styles.sleeve}
                disabled={busy}
                aria-label={`${v.PLAY}: ${item.mediaName}`}
                onClick={() => {
                    if (!toggleCurrent(item.mediaPublicId)) void play();
                }}
            >
                <PlaybackArt
                    className="size-full"
                    busy={busy}
                    id={item.mediaPublicId}
                >
                    {item.mediaImageUrl &&
                    failedImage !== item.mediaImageUrl ? (
                        <Image
                            src={item.mediaImageUrl}
                            alt=""
                            width={250}
                            height={250}
                            className={styles.sleeveImage}
                            onError={() => setFailedImage(item.mediaImageUrl)}
                        />
                    ) : (
                        <Music2 size={28} strokeWidth={1} aria-hidden="true" />
                    )}
                </PlaybackArt>
            </button>
            <div className={styles.listenCopy}>
                <div className={styles.attribution}>
                    <span className={styles.listenerAvatar} aria-hidden="true">
                        {item.userImageUrl &&
                        failedAvatar !== item.userImageUrl ? (
                            <Image
                                src={item.userImageUrl}
                                alt=""
                                width={24}
                                height={24}
                                onError={() =>
                                    setFailedAvatar(item.userImageUrl)
                                }
                            />
                        ) : (
                            item.username.slice(0, 1).toUpperCase()
                        )}
                    </span>
                    <span>{item.username}</span>
                    <time dateTime={item.listenedAt}>
                        {timeAgo(item.listenedAt, v.JUST_NOW, [
                            v.SOCIAL_MINUTES_AGO,
                            v.SOCIAL_HOURS_AGO,
                            v.SOCIAL_DAYS_AGO,
                        ])}
                    </time>
                </div>
                <h3 className={styles.trackTitle}>{item.mediaName}</h3>
                <div className={styles.trackActions}>
                    {[
                        {
                            icon: Heart,
                            label: v.LIKE,
                            action: () =>
                                rockIt.mediaManager.toggleLikeMedia(
                                    item.mediaPublicId
                                ),
                        },
                        {
                            icon: ListPlus,
                            label: v.ADD_TO_QUEUE,
                            action: () =>
                                sharingManager.queueSharedMedia(
                                    item.mediaPublicId
                                ),
                        },
                        {
                            icon: Share2,
                            label: v.FRIENDS_SHARE,
                            action: () =>
                                sharingManager.compose(item.mediaPublicId),
                        },
                    ].map(({ icon: Icon, label, action }) => (
                        <button
                            key={label}
                            aria-label={`${label}: ${item.mediaName}`}
                            title={label}
                            onClick={() => {
                                void action();
                            }}
                        >
                            <Icon size={18} aria-hidden="true" />
                            <span>{label}</span>
                        </button>
                    ))}
                </div>
            </div>
        </article>
    );
}

export default function FriendActivityFeed({
    activities,
}: {
    activities: FriendActivity[];
}): JSX.Element {
    const v = useVocabulary();
    const listId = useId();
    const rail = useRef<HTMLDivElement>(null);
    const [scroll, setScroll] = useState({ previous: false, next: false });
    useEffect(() => {
        const element = rail.current;
        if (!element) return;
        const update = (): void => {
            setScroll({
                previous: element.scrollLeft > 2,
                next:
                    element.scrollLeft + element.clientWidth <
                    element.scrollWidth - 2,
            });
        };
        const resize = new ResizeObserver(update);
        resize.observe(element);
        element.addEventListener("scroll", update, { passive: true });
        update();
        return () => {
            resize.disconnect();
            element.removeEventListener("scroll", update);
        };
    }, [activities.length]);

    const page = (direction: number): void => {
        const element = rail.current;
        if (!element) return;
        element.scrollBy({
            left: direction * element.clientWidth * 0.8,
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                .matches
                ? "auto"
                : "smooth",
        });
    };
    return (
        <section
            className={styles.friendsActivity}
            aria-labelledby="social-recent-title"
            id="social-recent"
        >
            <div className={styles.activityHeader}>
                <h2 id="social-recent-title" className={styles.sectionTitle}>
                    {v.FRIENDS_RECENT_LISTENS}
                </h2>
                {(scroll.previous || scroll.next) && (
                    <div className={styles.railControls}>
                        <button
                            type="button"
                            aria-label={v.FRIENDS_ACTIVITY_PREVIOUS}
                            disabled={!scroll.previous}
                            aria-controls={listId}
                            onClick={() => page(-1)}
                        >
                            <ChevronLeft size={16} aria-hidden />
                        </button>
                        <button
                            type="button"
                            aria-label={v.FRIENDS_ACTIVITY_NEXT}
                            disabled={!scroll.next}
                            aria-controls={listId}
                            onClick={() => page(1)}
                        >
                            <ChevronRight size={16} aria-hidden />
                        </button>
                    </div>
                )}
            </div>
            {activities.length === 0 ? (
                <p className={styles.quietMessage}>
                    {v.FRIENDS_ACTIVITY_WILL_APPEAR}
                </p>
            ) : (
                <div id={listId} ref={rail} className={styles.activityRail}>
                    {activities.map((item, i) => (
                        <ActivitySleeve
                            key={`${item.userPublicId}-${item.mediaPublicId}-${item.listenedAt}-${i}`}
                            item={item}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}
