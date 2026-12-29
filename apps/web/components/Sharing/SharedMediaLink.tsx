"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { openPublicMediaLink, parsePublicMediaTimestamp } from "@rockit/shared";
import { rockIt } from "@/lib/rockit/rockIt";

export default function SharedMediaLink(): null {
    const params = useSearchParams();
    const publicId = params.get("media");
    const timestamp = parsePublicMediaTimestamp(params.get("t"));
    useEffect(() => {
        if (!publicId) return;
        let active = true;
        void openPublicMediaLink(rockIt, { publicId, timestamp }, () => active);
        return () => {
            active = false;
        };
    }, [publicId, timestamp]);
    return null;
}
