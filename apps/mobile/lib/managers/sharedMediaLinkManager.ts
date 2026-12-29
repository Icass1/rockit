import {
    createAtom,
    openPublicMediaLink,
    type PublicMediaLink,
    type PublicMediaLinkHost,
    type ReadonlyAtom,
} from "@rockit/shared";

/** Keeps a shared link across session bootstrap and login, then opens it once. */
export class SharedMediaLinkManager {
    private _pendingAtom = createAtom<PublicMediaLink | undefined>(undefined);
    private _request = 0;

    constructor(private getHost: () => PublicMediaLinkHost) {}

    get pendingAtom(): ReadonlyAtom<PublicMediaLink | undefined> {
        return this._pendingAtom.getReadonlyAtom();
    }

    receive(link: PublicMediaLink): void {
        this._pendingAtom.set(link);
    }

    /** Call once the authenticated shell is mounted. The latest link wins. */
    async openPendingAsync(): Promise<void> {
        const link = this._pendingAtom.get();
        if (!link) return;
        this._pendingAtom.set(undefined);
        const request = ++this._request;
        const host = this.getHost();
        try {
            await openPublicMediaLink(
                host,
                link,
                () => request === this._request
            );
        } catch {
            if (request === this._request)
                host.notificationManager.notifyError(
                    host.vocabularyManager.vocabulary.ERROR
                );
        }
    }

    /** Drop in-flight work; a link still waiting for a session is kept. */
    stop(): void {
        this._request++;
    }
}
