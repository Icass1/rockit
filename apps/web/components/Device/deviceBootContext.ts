import { createContext, useContext } from "react";
import type { DeviceBootState } from "@/models/interfaces/deviceBoot";

export const DeviceBootContext = createContext<DeviceBootState | null>(null);

/** The values the app shell started from, or null on a server-rendered page. */
export function useDeviceBoot(): DeviceBootState | null {
    return useContext(DeviceBootContext);
}
