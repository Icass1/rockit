import path from "path";
import type { NextConfig } from "next";

const workspaceRoot = path.join(__dirname, "../..");
const backendUrl =
    process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

const nextConfig: NextConfig = {
    outputFileTracingRoot: workspaceRoot,
    // The dev server is opened from other machines on the LAN.
    allowedDevOrigins: ["ignaciodev"],
    transpilePackages: [
        "@rockit/shared",
        "@rockit/platform-browser",
        "@rockit/ui",
    ],
    // REST calls go through the lab's own origin, so the backend needs no CORS
    // entry for it; the sync WebSocket connects to the backend directly.
    async rewrites() {
        return [
            { source: "/backend/:path*", destination: `${backendUrl}/:path*` },
        ];
    },
    webpack: (config) => {
        config.resolve.alias = {
            ...config.resolve.alias,
            "@/dto": path.resolve(workspaceRoot, "packages/shared/src/dto"),
            "@/environment": path.resolve(
                workspaceRoot,
                "packages/shared/src/environment"
            ),
        };
        return config;
    },
};

export default nextConfig;
