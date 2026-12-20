"use client";

import {
    useEffect,
    useRef,
    useState,
    type CSSProperties,
    type JSX,
} from "react";
import Image from "next/image";
import type { Friend } from "@rockit/shared";
import { Headphones } from "lucide-react";
import styles from "@/components/Friends/Friends.module.css";
import { useVocabulary } from "@/components/providers/VocabularyProvider";

function Avatar({
    name,
    src,
}: {
    name: string;
    src?: string | null;
}): JSX.Element {
    const [failed, setFailed] = useState<string>();
    return (
        <span className={styles.orbitAvatar} aria-hidden>
            {src && failed !== src ? (
                <Image
                    src={src}
                    alt=""
                    width={44}
                    height={44}
                    onError={() => setFailed(src)}
                />
            ) : (
                name.slice(0, 1).toUpperCase()
            )}
        </span>
    );
}

export default function FriendsOrbit({
    friends,
    self,
    onProfile,
    onSelf,
    onDirectory,
}: {
    friends: readonly Friend[];
    self?: { username: string; image?: string | null };
    onProfile: (publicId: string) => void;
    onSelf: () => void;
    onDirectory: () => void;
}): JSX.Element {
    const v = useVocabulary();
    const stage = useRef<HTMLDivElement>(null);
    const [wide, setWide] = useState(false);
    const [visible, setVisible] = useState(true);
    const [hoveredId, setHoveredId] = useState<string>();
    const [focusedId, setFocusedId] = useState<string>();
    useEffect(() => {
        if (!stage.current) return;
        const resize = new ResizeObserver(([entry]) =>
            setWide(entry.contentRect.width >= 395)
        );
        const visibility = new IntersectionObserver(([entry]) =>
            setVisible(entry.isIntersecting)
        );
        resize.observe(stage.current);
        visibility.observe(stage.current);
        return () => {
            resize.disconnect();
            visibility.disconnect();
        };
    }, []);

    const ordered = [...friends].sort(
        (a, b) =>
            Number(b.isOnline) - Number(a.isOnline) ||
            a.username.localeCompare(b.username)
    );
    const count = ordered.filter((friend) => friend.isOnline).length;
    const capacity = wide ? 10 : 6;
    const shown = ordered.slice(0, capacity);
    const outerCount = Math.min(
        shown.length >= 2 ? Math.ceil(shown.length * 0.6) : shown.length,
        wide ? 6 : 4
    );
    const groups = [shown.slice(0, outerCount), shown.slice(outerCount)];
    const activeId = hoveredId ?? focusedId;
    const activeFriend = shown.find((friend) => friend.publicId === activeId);
    const isSelf = activeId === "self";
    const previewName = isSelf
        ? (self?.username ?? v.SOCIAL_YOU)
        : activeFriend?.username;
    const previewTrack = activeFriend?.isOnline
        ? activeFriend.nowPlaying?.trim()
        : undefined;
    const previewDetail =
        previewTrack ||
        (isSelf
            ? v.SOCIAL_YOU
            : activeFriend?.isOnline
              ? v.FRIENDS_ONLINE
              : v.FRIENDS_OFFLINE);
    return (
        <section
            className={styles.circleRegion}
            data-testid="listening-circle"
            aria-label={v.SOCIAL_CIRCLE_TITLE}
        >
            <div className={styles.orbitHeader}>
                <h2>{v.SOCIAL_CIRCLE_TITLE}</h2>
                {count > 0 && (
                    <span className={styles.orbitOnline}>
                        {v.FRIENDS_ONLINE_COUNT.replace(
                            "{count}",
                            String(count)
                        )}
                    </span>
                )}
            </div>
            <div
                ref={stage}
                className={styles.orbitStage}
                data-testid="listening-circle-stage"
                data-offscreen={!visible}
            >
                <span className={styles.orbitRingOuter} aria-hidden />
                <span className={styles.orbitRingInner} aria-hidden />
                <button
                    type="button"
                    className={styles.orbitCenter}
                    onClick={onSelf}
                    aria-label={v.SOCIAL_PROFILE_SELF}
                    onPointerEnter={(event) => {
                        if (event.pointerType === "mouse") setHoveredId("self");
                    }}
                    onPointerLeave={() => setHoveredId(undefined)}
                    onFocus={() => setFocusedId("self")}
                    onBlur={() => setFocusedId(undefined)}
                >
                    <Avatar
                        name={self?.username ?? v.SOCIAL_YOU}
                        src={self?.image}
                    />
                </button>
                {groups.map((group, ring) =>
                    group.map((friend, index) => {
                        const phase =
                            ((index + (ring === 0 ? 0.4 : 0.1)) /
                                group.length) %
                            1;
                        const delay = -(ring === 0
                            ? phase * 46
                            : (1 - phase) * 34);
                        return (
                            <button
                                key={friend.publicId}
                                type="button"
                                className={styles.orbitNode}
                                data-ring={ring}
                                data-online={friend.isOnline}
                                style={
                                    {
                                        "--orbit-phase": `${phase * 100}%`,
                                        "--orbit-delay": `${delay}s`,
                                    } as CSSProperties
                                }
                                onClick={() => onProfile(friend.publicId)}
                                onPointerEnter={(event) => {
                                    if (event.pointerType === "mouse")
                                        setHoveredId(friend.publicId);
                                }}
                                onPointerLeave={() => setHoveredId(undefined)}
                                onFocus={() => setFocusedId(friend.publicId)}
                                onBlur={() => setFocusedId(undefined)}
                                aria-label={v.SOCIAL_PROFILE_OPEN.replace(
                                    "{name}",
                                    friend.username
                                )}
                            >
                                <Avatar
                                    name={friend.username}
                                    src={friend.imageUrl}
                                />
                            </button>
                        );
                    })
                )}
                {previewName && (
                    <div
                        className={styles.orbitPreview}
                        data-testid="listening-circle-preview"
                        data-online={activeFriend?.isOnline}
                        aria-hidden
                    >
                        <Avatar
                            name={previewName}
                            src={isSelf ? self?.image : activeFriend?.imageUrl}
                        />
                        <div className={styles.orbitPreviewCopy}>
                            <strong>{previewName}</strong>
                            <small>
                                {previewTrack && <Headphones size={12} />}
                                {previewDetail}
                            </small>
                        </div>
                    </div>
                )}
            </div>
            {friends.length === 0 && (
                <p className={styles.quietMessage}>{v.SOCIAL_CIRCLE_EMPTY}</p>
            )}
            {friends.length > capacity && (
                <button
                    type="button"
                    className={styles.directoryExpand}
                    onClick={onDirectory}
                >
                    {v.FRIENDS_ORBIT_MORE.replace(
                        "{count}",
                        String(friends.length)
                    )}
                </button>
            )}
        </section>
    );
}
