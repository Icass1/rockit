/** The values a row is filed under in one index; none files it nowhere. */
export type SyncIndexValues = string | readonly string[] | null | undefined;

export type SyncStoredRow = [table: string, key: string, value: unknown];

export type SyncPhase =
    | "loading"
    | "connecting"
    | "bootstrapping"
    | "catching-up"
    | "live"
    | "offline"
    | "unauthorized"
    /** The server no longer speaks this client's protocol; the app must be updated. */
    | "unsupported"
    | "signed-out"
    | "error";
