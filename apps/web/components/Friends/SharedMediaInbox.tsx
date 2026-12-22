"use client";

import { useId, useState, type JSX } from "react";
import Image from "next/image";
import Link from "next/link";
import { useStore } from "@nanostores/react";
import { Inbox, Music2, Send, Trash2 } from "lucide-react";
import styles from "@/components/Friends/Friends.module.css";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import {
    CollectionPlay,
    PlaybackArt,
    toggleCurrent,
} from "@/components/ui/Playback/Playback";

export default function SharedMediaInbox(): JSX.Element {
    const { sharingManager } = useRuntimeServices();
    const v = useVocabulary();
    const error = useStore(sharingManager.errorAtom);
    const loading = useStore(sharingManager.loadingAtom);
    const [view, setView] = useState<"inbox" | "sent">("inbox");
    const $inbox = useStore(sharingManager.inboxAtom);
    const $sent = useStore(sharingManager.sentAtom);
    const items = view === "inbox" ? $inbox : $sent;
    const [expanded, setExpanded] = useState(false);
    const listId = useId();
    const visibleItems = expanded ? items : items.slice(0, 3);

    const unreadCount = $inbox.filter((i) => !i.seen).length;

    return (
        <div className="flex flex-col gap-3" aria-busy={loading}>
            {error && <p role="alert">{error}</p>}
            <div className={styles.inboxNavigation}>
                <button
                    aria-pressed={view === "inbox"}
                    onClick={() => {
                        setView("inbox");
                        setExpanded(false);
                    }}
                    className={
                        "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors " +
                        (view === "inbox"
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-muted-foreground hover:text-foreground-strong")
                    }
                >
                    <Inbox size={14} />
                    {v.FRIENDS_SHARE_RECEIVED}
                    {unreadCount > 0 && (
                        <span className="bg-foreground-strong/20 rounded-full px-1.5 text-xs">
                            {unreadCount}
                        </span>
                    )}
                </button>
                <button
                    aria-pressed={view === "sent"}
                    onClick={() => {
                        setView("sent");
                        setExpanded(false);
                    }}
                    className={
                        "flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors " +
                        (view === "sent"
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-muted-foreground hover:text-foreground-strong")
                    }
                >
                    <Send size={14} />
                    {v.FRIENDS_SHARE_SENT}
                </button>
            </div>

            {items.length === 0 ? (
                <p className={styles.quietMessage}>{v.FRIENDS_NO_SHARED}</p>
            ) : (
                <div id={listId} className={styles.sharedItems}>
                    {visibleItems.map((item) => {
                        const unread = !item.seen && view === "inbox";
                        const isCollection = [
                            "album",
                            "playlist",
                            "artist",
                        ].includes(item.mediaType);
                        const cover = item.mediaImageUrl ? (
                            <Image
                                src={item.mediaImageUrl}
                                alt=""
                                width={66}
                                height={66}
                            />
                        ) : (
                            <Music2 size={20} />
                        );
                        const play = (): void => {
                            markSeen();
                            if (!toggleCurrent(item.mediaPublicId))
                                void sharingManager.playSharedMedia(
                                    item.mediaPublicId
                                );
                        };
                        const titleId = `${listId}-${item.publicId}`;
                        const markSeen = (): void => {
                            if (unread)
                                void sharingManager.markAsSeen(item.publicId);
                        };

                        return (
                            <div
                                key={item.publicId}
                                className={`play-target ${styles.sharedRow}`}
                                data-unread={unread}
                            >
                                {isCollection ? (
                                    <Link
                                        href={`/${item.mediaType}/${item.mediaPublicId}`}
                                        onClick={markSeen}
                                        className={styles.sharedCover}
                                        aria-label={v.FRIENDS_OPEN}
                                    >
                                        {cover}
                                    </Link>
                                ) : (
                                    <button
                                        type="button"
                                        className={styles.sharedCover}
                                        aria-label={v.PLAY}
                                        aria-describedby={titleId}
                                        onClick={play}
                                    >
                                        <PlaybackArt
                                            chip
                                            className="size-full"
                                            id={item.mediaPublicId}
                                        >
                                            {cover}
                                        </PlaybackArt>
                                    </button>
                                )}
                                <div className="min-w-0 flex-1">
                                    <p
                                        id={titleId}
                                        className="text-foreground-strong truncate text-sm font-medium"
                                    >
                                        {isCollection ? (
                                            <Link
                                                onClick={markSeen}
                                                href={`/${item.mediaType}/${item.mediaPublicId}`}
                                            >
                                                {item.mediaName}
                                            </Link>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={play}
                                            >
                                                {item.mediaName}
                                            </button>
                                        )}
                                    </p>
                                    <p className="text-subtle-foreground truncate text-xs">
                                        {view === "inbox"
                                            ? v.FRIENDS_SHARED_FROM.replace(
                                                  "{name}",
                                                  item.senderUsername
                                              )
                                            : v.FRIENDS_SHARED_TO.replace(
                                                  "{name}",
                                                  item.recipientUsername
                                              )}
                                    </p>
                                    {item.message && (
                                        <p className="text-disabled-foreground mt-0.5 truncate text-xs italic">
                                            &ldquo;{item.message}&rdquo;
                                        </p>
                                    )}
                                </div>
                                <div className={styles.sharedActions}>
                                    {isCollection &&
                                        item.mediaType !== "artist" && (
                                            <CollectionPlay
                                                chip
                                                name={item.mediaName}
                                                id={item.mediaPublicId}
                                                onActivate={markSeen}
                                            />
                                        )}
                                    <button
                                        type="button"
                                        aria-label={v.DELETE}
                                        aria-describedby={titleId}
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void sharingManager.deleteShare(
                                                item.publicId
                                            );
                                        }}
                                        className="text-subtle-foreground hover:text-destructive-soft grid place-items-center p-2"
                                    >
                                        <Trash2 size={16} aria-hidden />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
            {items.length > 3 && (
                <button
                    type="button"
                    className={styles.directoryExpand}
                    aria-expanded={expanded}
                    aria-controls={listId}
                    onClick={() => setExpanded(!expanded)}
                >
                    {expanded
                        ? v.FRIENDS_SHOW_LESS
                        : v.FRIENDS_SHOW_ALL_SHARES.replace(
                              "{count}",
                              String(items.length)
                          )}
                </button>
            )}
        </div>
    );
}
