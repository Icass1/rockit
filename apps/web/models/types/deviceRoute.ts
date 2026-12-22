/** A screen rendered from the device's synced copy, without the server. */
export type DeviceRoute =
    | { screen: "library" }
    | { screen: "liked" }
    | { screen: "album" | "playlist"; publicId: string };
