import { createSerwistRoute } from "@serwist/turbopack";
import { APP_SHELL_PATH } from "@/lib/device/deviceRoutes";

// Evaluated once per build. These documents name the build's scripts, so a
// rebuild of the same commit must replace them too.
const revision = crypto.randomUUID();

export const { dynamic, dynamicParams, revalidate, generateStaticParams, GET } =
    createSerwistRoute({
        additionalPrecacheEntries: [
            { url: "/~offline", revision },
            { url: APP_SHELL_PATH, revision },
        ],
        swSrc: "app/sw.ts",
        useNativeEsbuild: true,
    });
