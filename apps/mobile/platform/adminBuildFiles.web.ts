import type { AdminApk } from "@/models/interfaces/adminApk";
import { Http } from "@/lib/http";

export const buildLinkLabel = "SHARING_COPY_LINK";

export async function publishBuildLink(
    link: Promise<string>
): Promise<"copied" | "shared"> {
    const clipboard = navigator.clipboard;
    if (clipboard?.write && typeof ClipboardItem !== "undefined") {
        // Safari requires starting the write within the tap, before the URL arrives.
        const contents = link.then(
            (url) => new Blob([url], { type: "text/plain" })
        );
        await Promise.all([
            contents,
            clipboard.write([new ClipboardItem({ "text/plain": contents })]),
        ]);
    } else {
        const url = await link;
        await clipboard.writeText(url);
    }
    return "copied";
}

export async function saveBuild(
    path: string,
    name: string,
    signal: AbortSignal
): Promise<void> {
    const result = await Http.downloadBinary(path, undefined, signal);
    if (signal.aborted) return;
    if (
        !result.isOk() ||
        result.result.contentType !== "application/vnd.android.package-archive"
    )
        throw new Error("APK unavailable");
    const url = URL.createObjectURL(result.result.blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = result.result.filename.endsWith(".apk")
        ? result.result.filename
        : name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function pickAdminApk(): Promise<AdminApk | undefined> {
    const file = await new Promise<File | undefined>((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = ".apk,application/vnd.android.package-archive";
        input.hidden = true;
        const finish = () => {
            resolve(input.files?.[0]);
            input.remove();
        };
        input.addEventListener("change", finish, { once: true });
        input.addEventListener("cancel", finish, { once: true });
        document.body.appendChild(input);
        input.click();
    });
    if (!file) return undefined;
    return {
        name: file.name,
        size: file.size,
        readBase64Chunk(start, end) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () =>
                    resolve(String(reader.result).split(",", 2)[1]);
                reader.onerror = reject;
                reader.readAsDataURL(file.slice(start, end));
            });
        },
    };
}
