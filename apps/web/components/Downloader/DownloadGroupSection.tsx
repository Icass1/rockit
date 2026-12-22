"use client";

import { memo, useContext, useState, type JSX } from "react";
import Image from "next/image";
import type { DownloadBrowseGroupResponse } from "@/dto";
import { useStore } from "@nanostores/react";
import { SyncClientContext } from "@rockit/ui/headless/sync";
import {
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ExternalLink,
    Library,
    LoaderCircle,
    MoreHorizontal,
    Music,
    RefreshCw,
    Trash2,
    X,
} from "lucide-react";
import { rockIt } from "@/lib/rockit/rockIt";
import Link from "@/components/Device/AppLink";
import DownloadCoverCard from "@/components/Downloader/DownloadCoverCard";
import { useVocabulary } from "@/components/providers/VocabularyProvider";
import ContextMenuContent from "@/components/ui/ContextMenu/Content";
import { useContextMenu } from "@/components/ui/ContextMenu/context";
import ContextMenu from "@/components/ui/ContextMenu/ContextMenu";
import ContextMenuOption from "@/components/ui/ContextMenu/Option";
import ContextMenuTrigger from "@/components/ui/ContextMenu/Trigger";
import { Dialog } from "@/components/ui/Dialog";

function GroupMenuButton({
    label,
    className,
}: {
    label: string;
    className: string;
}): JSX.Element {
    const { _setContextMenuOpen, _setContextMenuPos } = useContextMenu();
    return (
        <button
            className={className}
            aria-label={label}
            aria-haspopup="menu"
            onClick={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect();
                _setContextMenuPos?.(
                    event.detail === 0
                        ? [bounds.left, bounds.bottom]
                        : [event.clientX, event.clientY]
                );
                _setContextMenuOpen?.((open) => !open);
            }}
        >
            <MoreHorizontal size={16} />
        </button>
    );
}

function DownloadGroupSection({
    group,
}: {
    group: DownloadBrowseGroupResponse;
}): JSX.Element {
    const vocabulary = useVocabulary();
    const syncClient = useContext(SyncClientContext) ?? undefined;
    const detail = useStore(rockIt.downloaderManager.detailAtom);
    const pending = useStore(rockIt.downloaderManager.groupPendingAtom)[
        group.publicId
    ];
    const allCancelled =
        group.active === 0 && group.success === 0 && group.fail === 0;
    const cancelGroup = (): Promise<void> =>
        rockIt.downloaderManager.runGroupActionAsync(group, "cancel");
    const deleteGroup = (): void => {
        if (allCancelled) {
            void rockIt.downloaderManager.runGroupActionAsync(group, "delete");
        } else {
            setConfirmingDelete(true);
        }
    };
    const expanded = detail?.groupId === group.publicId;
    const [confirmingDelete, setConfirmingDelete] = useState(false);
    const title =
        group.sourceType === "album"
            ? vocabulary.ALBUMS
            : group.sourceType === "playlist"
              ? vocabulary.PLAYLISTS
              : vocabulary.DOWNLOADS;
    const items = expanded ? detail.items : group.items;
    const buttonClass =
        "flex items-center gap-2 rounded-lg bg-muted px-3 py-2 text-xs text-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40";
    return (
        <section
            className="border-border-subtle bg-secondary/40 rounded-xl border p-4"
            aria-busy={!!pending}
        >
            <ContextMenu>
                <div className="flex flex-wrap items-start gap-4">
                    <div className="min-w-0 flex-1">
                        <ContextMenuTrigger>
                            <div className="flex items-start gap-4">
                                <div className="bg-muted relative h-20 w-20 shrink-0 overflow-hidden rounded-lg">
                                    {group.imageUrl ? (
                                        <Image
                                            src={group.imageUrl}
                                            alt={group.name}
                                            fill
                                            sizes="80px"
                                            className="object-cover"
                                        />
                                    ) : (
                                        <Music className="text-subtle-foreground m-6 h-8 w-8" />
                                    )}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-muted-foreground text-xs">
                                        {title}
                                        {group.provider
                                            ? ` · ${group.provider}`
                                            : ""}
                                    </p>
                                    <h2 className="text-foreground-strong mt-1 truncate font-semibold">
                                        {group.sourceUrl ? (
                                            <Link
                                                href={group.sourceUrl}
                                                className="hover:underline"
                                            >
                                                {group.name}
                                            </Link>
                                        ) : (
                                            group.name
                                        )}
                                    </h2>
                                    <p className="text-muted-foreground mt-1 text-xs">
                                        {group.total} {vocabulary.SONGS} ·{" "}
                                        {group.success} {vocabulary.COMPLETED} ·{" "}
                                        {group.fail} {vocabulary.FAILED}
                                    </p>
                                    {group.active > 0 && (
                                        <p
                                            role="status"
                                            className="text-primary-soft mt-1 text-xs"
                                        >
                                            {vocabulary.DOWNLOADING} ·{" "}
                                            {group.active}
                                        </p>
                                    )}
                                </div>
                            </div>
                        </ContextMenuTrigger>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <GroupMenuButton
                            className={buttonClass}
                            label={vocabulary.MORE_OPTIONS}
                        />
                        <button
                            className={buttonClass}
                            disabled={!!pending || group.inLibrary}
                            onClick={() =>
                                void rockIt.downloaderManager.runGroupActionAsync(
                                    group,
                                    "library",
                                    syncClient
                                )
                            }
                        >
                            {pending === "library" ? (
                                <LoaderCircle
                                    size={14}
                                    className="animate-spin"
                                />
                            ) : (
                                <Library size={14} />
                            )}
                            {group.inLibrary
                                ? vocabulary.ADDED_TO_LIBRARY
                                : vocabulary.ADD_TO_LIBRARY}
                        </button>
                        <button
                            className={buttonClass}
                            disabled={!!pending || !group.canManage}
                            onClick={() =>
                                void rockIt.downloaderManager.runGroupActionAsync(
                                    group,
                                    "retry"
                                )
                            }
                        >
                            {pending === "retry" ? (
                                <LoaderCircle
                                    size={14}
                                    className="animate-spin"
                                />
                            ) : (
                                <RefreshCw size={14} />
                            )}
                            {vocabulary.REDOWNLOAD}
                        </button>
                        {group.active > 0 ? (
                            <button
                                className={buttonClass}
                                disabled={!!pending}
                                onClick={cancelGroup}
                            >
                                <X size={14} />
                                {vocabulary.DOWNLOAD_CANCEL}
                            </button>
                        ) : (
                            <button
                                className={buttonClass}
                                disabled={
                                    !!pending ||
                                    !(group.canManage || allCancelled)
                                }
                                onClick={deleteGroup}
                            >
                                <Trash2 size={14} />
                                {vocabulary.DELETE}
                            </button>
                        )}
                        {group.providerUrl && (
                            <a
                                className={buttonClass}
                                href={group.providerUrl}
                                target="_blank"
                                rel="noreferrer"
                            >
                                <ExternalLink size={14} />
                                {group.provider}
                            </a>
                        )}
                    </div>
                </div>
                <ContextMenuContent
                    cover={group.imageUrl ?? undefined}
                    title={group.name}
                    description={[title, group.provider]
                        .filter(Boolean)
                        .join(" · ")}
                >
                    <ContextMenuOption
                        disable={!!pending || group.inLibrary}
                        onClick={() =>
                            void rockIt.downloaderManager.runGroupActionAsync(
                                group,
                                "library",
                                syncClient
                            )
                        }
                    >
                        <Library size={16} />
                        {group.inLibrary
                            ? vocabulary.ADDED_TO_LIBRARY
                            : vocabulary.ADD_TO_LIBRARY}
                    </ContextMenuOption>
                    <ContextMenuOption
                        disable={!!pending || !group.canManage}
                        onClick={() =>
                            void rockIt.downloaderManager.runGroupActionAsync(
                                group,
                                "retry"
                            )
                        }
                    >
                        <RefreshCw size={16} />
                        {vocabulary.REDOWNLOAD}
                    </ContextMenuOption>
                    {group.active > 0 ? (
                        <ContextMenuOption
                            disable={!!pending}
                            onClick={cancelGroup}
                        >
                            <X size={16} />
                            {vocabulary.DOWNLOAD_CANCEL}
                        </ContextMenuOption>
                    ) : (
                        <ContextMenuOption
                            disable={
                                !!pending || !(group.canManage || allCancelled)
                            }
                            onClick={deleteGroup}
                        >
                            <Trash2 size={16} />
                            {vocabulary.DELETE}
                        </ContextMenuOption>
                    )}
                </ContextMenuContent>
            </ContextMenu>
            <button
                className="text-foreground my-4 flex items-center gap-2 text-sm"
                aria-expanded={expanded}
                aria-controls={`tracks-${group.publicId}`}
                onClick={() =>
                    expanded
                        ? rockIt.downloaderManager.closeGroup()
                        : void rockIt.downloaderManager.openGroupAsync(
                              group.publicId
                          )
                }
            >
                <ChevronDown
                    size={16}
                    className={expanded ? "rotate-180" : ""}
                />
                {expanded
                    ? vocabulary.DOWNLOADER_HIDE_TRACKS
                    : vocabulary.DOWNLOADER_SHOW_TRACKS}
                {group.matching !== group.total ? ` · ${group.matching}` : ""}
            </button>
            <div id={`tracks-${group.publicId}`}>
                {expanded && detail.loading ? (
                    <div
                        role="status"
                        className="text-muted-foreground flex items-center gap-2 text-sm"
                    >
                        <LoaderCircle size={20} className="animate-spin" />
                        {vocabulary.DOWNLOADING}
                    </div>
                ) : expanded && detail.error ? (
                    <div role="alert" className="text-destructive-soft">
                        {detail.error}
                        <button
                            className={buttonClass}
                            onClick={() =>
                                void rockIt.downloaderManager.openGroupAsync(
                                    group.publicId,
                                    detail.offset
                                )
                            }
                        >
                            {vocabulary.RETRY}
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
                        {items.map((item) => (
                            <DownloadCoverCard
                                key={item.publicId}
                                item={item}
                            />
                        ))}
                    </div>
                )}
            </div>
            {expanded && !detail.loading && (
                <div className="text-muted-foreground mt-4 flex items-center justify-end gap-3 text-xs">
                    <button
                        className={buttonClass}
                        aria-label={vocabulary.DOWNLOADER_PREVIOUS_PAGE}
                        disabled={detail.offset === 0}
                        onClick={() =>
                            void rockIt.downloaderManager.openGroupAsync(
                                group.publicId,
                                Math.max(0, detail.offset - 48)
                            )
                        }
                    >
                        <ChevronLeft size={16} />
                    </button>
                    <span>
                        {vocabulary.DOWNLOADER_PAGE}{" "}
                        {Math.floor(detail.offset / 48) + 1}
                    </span>
                    <button
                        className={buttonClass}
                        aria-label={vocabulary.DOWNLOADER_NEXT_PAGE}
                        disabled={!detail.hasMore}
                        onClick={() =>
                            void rockIt.downloaderManager.openGroupAsync(
                                group.publicId,
                                detail.offset + 48
                            )
                        }
                    >
                        <ChevronRight size={16} />
                    </button>
                </div>
            )}
            <Dialog
                open={confirmingDelete}
                onClose={() => setConfirmingDelete(false)}
                titleId={`delete-${group.publicId}`}
                size="md"
            >
                <h3 id={`delete-${group.publicId}`} className="font-semibold">
                    {group.name}
                </h3>
                <p className="text-foreground my-4 text-sm">
                    {vocabulary.DOWNLOADER_DELETE_GROUP}
                </p>
                <div className="flex justify-end gap-3">
                    <button
                        className={buttonClass}
                        onClick={() => setConfirmingDelete(false)}
                    >
                        {vocabulary.CANCEL}
                    </button>
                    <button
                        className={buttonClass}
                        onClick={() => {
                            setConfirmingDelete(false);
                            void rockIt.downloaderManager.runGroupActionAsync(
                                group,
                                "delete"
                            );
                        }}
                    >
                        {vocabulary.DELETE}
                    </button>
                </div>
            </Dialog>
        </section>
    );
}
export default memo(DownloadGroupSection);
