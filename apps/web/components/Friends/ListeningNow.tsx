"use client";

import type { JSX } from "react";
import Image from "next/image";
import { useStore } from "@nanostores/react";
import { Headphones } from "lucide-react";
import type { Friend, FriendActivity } from "@/models/interfaces";
import styles from "@/components/Friends/Friends.module.css";
import ListenTogetherPanel from "@/components/Friends/ListenTogetherPanel";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

export default function ListeningNow({
    friends,
    activity,
    onProfile,
}: {
    friends: Friend[];
    activity: FriendActivity[];
    onProfile: (id: string) => void;
}): JSX.Element {
    const v = useVocabulary();
    const { listenTogetherManager } = useRuntimeServices();
    const busy = useStore(listenTogetherManager.loadingAtom);
    const active = useStore(listenTogetherManager.activeSessionAtom);
    const sessions = useStore(listenTogetherManager.sessionsAtom);
    const online = friends.filter((friend) => friend.isOnline);
    const ordered = [...online].sort(
        (a, b) => Number(Boolean(b.nowPlaying)) - Number(Boolean(a.nowPlaying))
    );
    return (
        <section
            className={styles.liveRegion}
            aria-labelledby="friends-listening-now"
        >
            <h2 className={styles.sectionTitle} id="friends-listening-now">
                {v.FRIENDS_LISTENING_NOW.replace(
                    "{count}",
                    String(
                        ordered.filter((friend) =>
                            Boolean(friend.nowPlaying?.trim())
                        ).length
                    )
                )}
            </h2>
            <div className={styles.liveList}>
                {ordered.map((friend) => {
                    const cover =
                        friend.nowPlaying &&
                        activity.find(
                            (item) =>
                                item.userPublicId === friend.publicId &&
                                item.mediaName === friend.nowPlaying
                        )?.mediaImageUrl;
                    return (
                        <div className={styles.liveRow} key={friend.publicId}>
                            <button
                                type="button"
                                className={styles.liveIdentity}
                                onClick={() => onProfile(friend.publicId)}
                                title={friend.username}
                                aria-label={v.SOCIAL_PROFILE_OPEN.replace(
                                    "{name}",
                                    friend.username
                                )}
                            >
                                <span className={styles.liveCover} aria-hidden>
                                    {cover || friend.imageUrl ? (
                                        <Image
                                            src={cover || friend.imageUrl!}
                                            alt=""
                                            width={42}
                                            height={42}
                                        />
                                    ) : (
                                        <Headphones size={17} aria-hidden />
                                    )}
                                </span>
                                <span className={styles.liveCopy}>
                                    <strong>
                                        {friend.nowPlaying || friend.username}
                                    </strong>
                                    <small>
                                        {friend.nowPlaying
                                            ? friend.username
                                            : v.FRIENDS_ONLINE}
                                    </small>
                                </span>
                            </button>
                            <button
                                type="button"
                                className={styles.liveInvite}
                                aria-label={`${v.FRIENDS_PARTY} · ${friend.username}`}
                                title={v.FRIENDS_PARTY}
                                disabled={busy || Boolean(active)}
                                onClick={() =>
                                    void listenTogetherManager.invite(
                                        friend.publicId
                                    )
                                }
                            >
                                <Headphones size={16} aria-hidden />
                            </button>
                        </div>
                    );
                })}
            </div>
            {ordered.length === 0 && !active && sessions.length === 0 && (
                <p className={styles.quietMessage}>{v.INVITE_FRIEND_LISTEN}</p>
            )}
            {(active || sessions.length > 0) && <ListenTogetherPanel compact />}
        </section>
    );
}
