/** Must match ``PUBLIC_ID_PATTERN`` in the backend's sync mutations. */
const PUBLIC_ID_LENGTH = 32;
const PUBLIC_ID_ALPHABET =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** A new public id, for rows the client creates before the server knows them. */
export function createSyncPublicId(): string {
    const bytes = new Uint8Array(PUBLIC_ID_LENGTH);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(
        bytes,
        (byte) => PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length]
    ).join("");
}
