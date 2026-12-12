"use client";

import { useId, type JSX } from "react";
import { getMediaInfoSections, type TMediaWithSearch } from "@rockit/shared";
import { useMediaInfo } from "@rockit/ui/headless/useMediaInfo";
import { X } from "lucide-react";
import { Http } from "@/lib/api/browser";
import { rockIt } from "@/lib/rockit/rockIt";
import {
    useLanguage,
    useVocabulary,
} from "@/components/providers/VocabularyProvider";
import { Dialog } from "@/components/ui/Dialog";

export default function MediaInfoDialog({
    media,
    onClose,
}: {
    media: TMediaWithSearch;
    onClose: () => void;
}): JSX.Element {
    const v = useVocabulary();
    const language = useLanguage();
    const titleId = useId();
    const resource = useMediaInfo(
        Http,
        media.publicId,
        (message) => rockIt.notificationManager.notifyError(message),
        v.MEDIA_INFO_ERROR
    );
    const failed = resource.error || resource.data?.status === "error";
    return (
        <Dialog open onClose={onClose} titleId={titleId}>
            <div className="mb-5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                    <h2 id={titleId} className="text-lg font-semibold">
                        {v.MEDIA_INFO_TITLE}
                    </h2>
                    <p className="text-muted-foreground mt-1 text-sm break-words">
                        {media.name}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onClose}
                    aria-label={v.MEDIA_INFO_CLOSE}
                    className="hover:bg-muted focus-visible:ring-primary rounded-full p-2 focus-visible:ring-2"
                >
                    <X className="h-5 w-5" />
                </button>
            </div>
            <div className="space-y-6">
                {getMediaInfoSections(media, resource.data, v, language).map(
                    (section) => (
                        <section key={section.title}>
                            <h3 className="text-foreground-strong mb-2 text-sm font-semibold">
                                {section.title}
                            </h3>
                            <dl className="divide-border divide-y text-sm">
                                {section.rows.map((row) => (
                                    <div
                                        key={row.label}
                                        className="grid grid-cols-2 gap-4 py-2"
                                    >
                                        <dt className="text-muted-foreground break-words">
                                            {row.label}
                                        </dt>
                                        <dd className="text-right break-words select-text">
                                            {row.value}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    )
                )}
                {resource.loading && (
                    <div role="status" className="space-y-2">
                        <p className="text-muted-foreground text-sm">
                            {v.MEDIA_INFO_LOADING}
                        </p>
                        <div className="skeleton h-8 rounded" />
                        <div className="skeleton h-8 rounded" />
                    </div>
                )}
                {failed ? (
                    <div role="alert" className="space-y-3">
                        <p className="text-destructive-soft text-sm">
                            {v.MEDIA_INFO_ERROR}
                        </p>
                        <button
                            type="button"
                            onClick={() => void resource.refresh()}
                            disabled={resource.loading}
                            className="border-border hover:bg-muted focus-visible:ring-primary rounded-lg border px-4 py-2 text-sm focus-visible:ring-2 disabled:opacity-50"
                        >
                            {v.RETRY}
                        </button>
                    </div>
                ) : (
                    !resource.loading &&
                    (!resource.data ||
                        resource.data.status === "unavailable") && (
                        <p className="text-muted-foreground text-sm">
                            {v.MEDIA_INFO_UNAVAILABLE}
                        </p>
                    )
                )}
            </div>
        </Dialog>
    );
}
