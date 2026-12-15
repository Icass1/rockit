import { BACKEND_URL } from "@/environment";
import {
    isOfflineMetadataPath,
    OFFLINE_METADATA_POLICY,
} from "@/utils/offlineMetadataPolicy";
import { CollectionHttp as BaseHttp } from "@rockit/shared";
import { CryptoDigestAlgorithm, digestStringAsync } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { fetch as expoFetch } from "expo/fetch";
import type { IApiFetchOptions } from "@/models/types/api";
import { HttpResult } from "@/models/types/httpTypes";
import {
    clearSessionCookie,
    getSessionCacheScope,
    getSessionCookie,
    saveSessionCookie,
    sessionGeneration,
} from "@/lib/api";

export class Http extends BaseHttp {
    protected static override async baseApiFetchAsync(
        path: string,
        options: IApiFetchOptions = {}
    ): Promise<Response> {
        const generation = sessionGeneration();
        const cookie = await getSessionCookie();
        const headers = new Headers(options.headers);
        if (options.body instanceof FormData) headers.delete("Content-Type");
        else if (!headers.has("Content-Type"))
            headers.set("Content-Type", "application/json");
        if (cookie) headers.set("Cookie", `session_id=${cookie}`);
        const accept = headers.get("Accept");
        const transport =
            accept?.includes("application/zip") ||
            accept === "application/vnd.android.package-archive"
                ? expoFetch
                : fetch;
        const response = await transport(`${BACKEND_URL}${path}`, {
            ...options,
            headers,
            credentials: "include",
        });
        if (generation === sessionGeneration())
            await saveSessionCookie(response, generation);
        return response as Response;
    }
    static async downloadAdminApkResponse(
        path: string,
        signal: AbortSignal
    ): Promise<Response> {
        const generation = sessionGeneration();
        const response = await this.baseApiFetchAsync(path, {
            method: "GET",
            headers: { Accept: "application/vnd.android.package-archive" },
            signal,
        });
        if (response.status === 401 && generation === sessionGeneration())
            await clearSessionCookie(generation);
        return response;
    }

    static async downloadZipResponse(
        payload: import("@rockit/shared").DownloadZipRequest,
        signal: AbortSignal
    ): Promise<Response> {
        const { DownloadZipRequestSchema } = await import("@rockit/shared");
        const stamp = sessionGeneration();
        const response = await this.baseApiFetchAsync(this.downloadZipURL(), {
            method: "POST",
            headers: { Accept: "application/zip, audio/*" },
            signal,
            body: JSON.stringify(DownloadZipRequestSchema.parse(payload)),
        });
        if (response.status === 401 && stamp === sessionGeneration())
            await clearSessionCookie(stamp);
        return response;
    }
}

let writes = Promise.resolve();
Http.middlewares = [
    async (next, context) => {
        const stamp = sessionGeneration();
        const scope = await getSessionCacheScope().catch(() => null);
        const response = await next();
        if (response.code === 401 && stamp === sessionGeneration()) {
            await clearSessionCookie(stamp);
            return response;
        }
        if (
            !scope ||
            stamp !== sessionGeneration() ||
            !isOfflineMetadataPath(context.path) ||
            (context.options.method && context.options.method !== "GET")
        )
            return response;
        try {
            const directory = new Directory(
                Paths.document,
                "metadata-v2",
                scope
            );
            const key = await digestStringAsync(
                CryptoDigestAlgorithm.SHA256,
                context.path
            );
            if (stamp !== sessionGeneration()) return response;
            const file = new File(directory, `${key}.json`);
            const sessionKey = await digestStringAsync(
                CryptoDigestAlgorithm.SHA256,
                "/user/session"
            );
            if (response.isOk()) {
                // A single self-contained response avoids hundreds of synchronous
                // per-media writes and cross-account references during normalization.
                const value = { savedAt: Date.now(), data: response.result };
                writes = writes
                    .then(() => {
                        if (stamp !== sessionGeneration()) return;
                        directory.create({
                            idempotent: true,
                            intermediates: true,
                        });
                        file.write(JSON.stringify(value));
                        const entries = directory
                            .list()
                            .filter(
                                (item): item is File =>
                                    item instanceof File &&
                                    item.name !== `${sessionKey}.json`
                            )
                            .sort(
                                (left, right) =>
                                    (left.modificationTime ?? 0) -
                                    (right.modificationTime ?? 0)
                            );
                        for (const expired of entries.slice(
                            0,
                            Math.max(
                                0,
                                entries.length -
                                    OFFLINE_METADATA_POLICY.maxPages
                            )
                        ))
                            expired.delete();
                    })
                    .catch(() => {});
                if (context.path === "/user/session") await writes;
            } else if (response.code === 0 && file.exists) {
                const value: unknown = JSON.parse(await file.text());
                if (
                    !value ||
                    typeof value !== "object" ||
                    !("savedAt" in value) ||
                    !("data" in value) ||
                    typeof value.savedAt !== "number" ||
                    (context.path !== "/user/session" &&
                        Date.now() - value.savedAt >
                            OFFLINE_METADATA_POLICY.maxAgeMs) ||
                    stamp !== sessionGeneration()
                )
                    return response;
                return new HttpResult({
                    ok: true,
                    code: 200,
                    message: "Offline cache",
                    result: context.schema.parse(value.data),
                });
            }
        } catch {
            /* Missing, corrupt or unavailable storage never masks an API result. */
        }
        return response;
    },
];
