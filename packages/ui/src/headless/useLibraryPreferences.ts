import { useRef, useState } from "react";
import type {
    UpdateLibraryPreferencesRequest as LibraryPreferences,
    SessionResponse,
} from "@rockit/shared";

/**
 * How the library screen is shown. A choice applies at once, also offline, and
 * is then saved to the account.
 */
export function useLibraryPreferences(
    session: SessionResponse | null | undefined,
    save: (preferences: LibraryPreferences) => Promise<unknown>
) {
    const account = session?.username;
    const [chosen, setChosen] = useState<{
        account?: string;
        value: LibraryPreferences;
    }>();
    const preferences: LibraryPreferences =
        chosen && chosen.account === account
            ? chosen.value
            : {
                  view: session?.libraryView ?? "masonry",
                  sort: session?.librarySort ?? "default",
                  filter: session?.libraryFilter ?? "all",
              };
    const latest = useRef({ account, preferences });
    latest.current = { account, preferences };
    // One save at a time, so the last choice is also the last one stored.
    const saves = useRef<Promise<unknown>>(Promise.resolve());

    function update(change: Partial<LibraryPreferences>): void {
        const value = { ...latest.current.preferences, ...change };
        latest.current = { account, preferences: value };
        setChosen({ account, value });
        saves.current = saves.current
            .then(() =>
                latest.current.account === account ? save(value) : undefined
            )
            .catch(() => undefined);
    }

    return { preferences, update };
}
