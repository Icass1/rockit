import { Directory, File, Paths } from "expo-file-system";
import { isAvailableAsync, shareAsync } from "expo-sharing";
import { Share } from "react-native";
import type { AdminApk } from "@/models/interfaces/adminApk";
import { Http } from "@/lib/http";

const apkMimeType = "application/vnd.android.package-archive";
export const buildLinkLabel = "SHARE";

export async function publishBuildLink(
    link: Promise<string>
): Promise<"copied" | "shared"> {
    await Share.share({ message: await link });
    return "shared";
}

export async function saveBuild(
    path: string,
    name: string,
    signal: AbortSignal
): Promise<void> {
    if (!(await isAvailableAsync())) throw new Error("Sharing unavailable");
    const response = await Http.downloadAdminApkResponse(path, signal);
    if (signal.aborted) {
        await response.body?.cancel();
        return;
    }
    if (
        !response.ok ||
        !response.body ||
        response.headers.get("content-type")?.split(";")[0] !== apkMimeType
    )
        throw new Error("APK unavailable");
    const directory = new Directory(Paths.cache, `rockit-apk-${Date.now()}`);
    const file = new File(directory, name);
    try {
        directory.create();
        file.create();
        await response.body.pipeTo(file.writableStream(), { signal });
        if (!signal.aborted)
            await shareAsync(file.uri, {
                mimeType: apkMimeType,
                UTI: "public.data",
            });
    } finally {
        if (directory.exists) directory.delete();
    }
}

function toBase64(bytes: Uint8Array): string {
    const alphabet =
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let encoded = "";
    for (let index = 0; index < bytes.length; index += 3) {
        const value =
            (bytes[index] << 16) |
            ((bytes[index + 1] ?? 0) << 8) |
            (bytes[index + 2] ?? 0);
        encoded += alphabet[value >>> 18] + alphabet[(value >>> 12) & 63];
        encoded +=
            index + 1 < bytes.length ? alphabet[(value >>> 6) & 63] : "=";
        encoded += index + 2 < bytes.length ? alphabet[value & 63] : "=";
    }
    return encoded;
}

export async function pickAdminApk(): Promise<AdminApk | undefined> {
    const picked = await File.pickFileAsync();
    if (picked.canceled) return undefined;
    const file = picked.result;
    return {
        name: file.name,
        size: file.size,
        async readBase64Chunk(start, end) {
            const handle = file.open();
            try {
                handle.offset = start;
                return toBase64(handle.readBytes(end - start));
            } finally {
                handle.close();
            }
        },
    };
}
