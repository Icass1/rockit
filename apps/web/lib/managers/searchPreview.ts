import type { BaseSearchResultsItem } from "@rockit/shared";
import { Http } from "@/lib/http";
import { rockIt } from "@/lib/rockit/rockIt";

const delayMs = 1500;
const maxSeconds = 30;

export class SearchPreview {
    private cancel?: () => void;

    hover(
        element: HTMLElement,
        sources: readonly BaseSearchResultsItem[]
    ): () => void {
        this.cancel?.();
        const id = sources
            .map(
                ({ providerUrl }) =>
                    /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]+\/)?track\/([a-zA-Z0-9]{22})(?:[?#].*)?$/.exec(
                        providerUrl
                    )?.[1]
            )
            .find(Boolean);
        if (!id) return () => {};
        const player = rockIt.mediaPlayerManager;
        let audio: HTMLAudioElement | undefined;
        let frame = 0;
        let unsubscribe: (() => void) | undefined;
        let ducked = false;
        const restore = (): void => {
            if (ducked) player.setPreviewDucking(false);
            ducked = false;
            cancelAnimationFrame(frame);
        };
        const stop = (): void => {
            if (this.cancel !== stop) return;
            this.cancel = undefined;
            clearTimeout(timer);
            restore();
            unsubscribe?.();
            window.removeEventListener("blur", stop);
            document.removeEventListener("visibilitychange", stop);
            element.style.removeProperty("--preview-offset");
            element.removeAttribute("data-previewing");
            if (audio) {
                audio.onplaying =
                    audio.onwaiting =
                    audio.onended =
                    audio.onerror =
                    audio.onpause =
                        null;
                audio.pause();
                audio.removeAttribute("src");
                audio.load();
            }
        };
        const progress = (): void => {
            if (!audio || this.cancel !== stop) return;
            const duration =
                audio.duration > 0
                    ? Math.min(audio.duration, maxSeconds)
                    : maxSeconds;
            if (audio.currentTime >= duration) {
                stop();
                return;
            }
            element.style.setProperty(
                "--preview-offset",
                String(100 * (1 - audio.currentTime / duration))
            );
            frame = requestAnimationFrame(progress);
        };
        const start = async (): Promise<void> => {
            const response = await Http.getSpotifyPreview(id);
            if (this.cancel !== stop) return;
            if (
                !response.isOk() ||
                !response.result.previewUrl ||
                !element.isConnected
            ) {
                stop();
                return;
            }
            audio = new Audio();
            audio.volume = player.volumeAtom.get();
            unsubscribe = player.volumeAtom.listen((volume) => {
                if (audio) audio.volume = volume;
            });
            audio.onwaiting = restore;
            audio.onended = audio.onerror = audio.onpause = stop;
            audio.onplaying = () => {
                if (this.cancel !== stop || ducked) return;
                ducked = true;
                player.setPreviewDucking(true);
                element.setAttribute("data-previewing", "true");
                progress();
            };
            audio.src = response.result.previewUrl;
            await audio.play();
        };
        this.cancel = stop;
        const timer = setTimeout(() => void start().catch(stop), delayMs);
        window.addEventListener("blur", stop);
        document.addEventListener("visibilitychange", stop);
        return stop;
    }
}
