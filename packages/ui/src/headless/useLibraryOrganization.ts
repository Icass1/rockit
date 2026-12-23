import { useEffect, useRef, useState } from "react";
import type {
    BaseHttp,
    LibraryOrganizationResponse as LibraryOrganization,
} from "@rockit/shared";

export function useLibraryOrganization(
    http: Pick<
        typeof BaseHttp,
        "getLibraryOrganization" | "saveLibraryOrganization"
    >,
    account?: string
) {
    const [snapshot, setSnapshot] = useState<{
        account: string;
        value: LibraryOrganization;
    }>();
    const currentAccount = useRef(account);
    currentAccount.current = account;
    const pending = useRef<symbol | undefined>(undefined);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(false);
    const state =
        snapshot && snapshot.account === account ? snapshot.value : undefined;
    useEffect(() => {
        pending.current = undefined;
        setSaving(false);
        setError(false);
        if (!account) return;
        let active = true;
        void http
            .getLibraryOrganization()
            .then((result) => {
                if (!active) return;
                if (result.isOk())
                    setSnapshot({ account, value: result.result });
                else setError(true);
            })
            .catch(() => {
                if (active) setError(true);
            });
        return () => {
            active = false;
        };
    }, [account, http]);

    async function save(change: Partial<LibraryOrganization>) {
        if (!state || !account || pending.current) return;
        const request = Symbol();
        pending.current = request;
        setSaving(true);
        setError(false);
        const isCurrent = () =>
            currentAccount.current === account && pending.current === request;
        try {
            const result = await http.saveLibraryOrganization({
                ...state,
                ...change,
            });
            if (!isCurrent()) return;
            if (result.isOk()) setSnapshot({ account, value: result.result });
            else {
                setError(true);
                const fresh = await http.getLibraryOrganization();
                if (isCurrent() && fresh.isOk())
                    setSnapshot({ account, value: fresh.result });
            }
        } catch {
            if (isCurrent()) setError(true);
        } finally {
            if (isCurrent()) {
                pending.current = undefined;
                setSaving(false);
            }
        }
    }

    return { state, save, saving, error };
}

export type LibraryOrganizationControl = ReturnType<
    typeof useLibraryOrganization
>;
