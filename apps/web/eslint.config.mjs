import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

const RELATIVE_IMPORTS = {
    group: ["./", "../"],
    message:
        "Relative imports are not allowed. Use absolute imports instead (e.g., @/components/...)",
};

const NETWORK_IN_UI =
    "UI reads synced data through selectors and writes through domain commands; it never calls the network (docs/sync-engine/platform-migration-plan.md §4.1).";

/**
 * Folders and files already moved onto the sync engine. They may not import
 * the HTTP client; add each slice's UI here when it migrates.
 */
const SYNC_MIGRATED = [
    "components/Sync/**",
    "components/providers/WebSyncProvider.tsx",
    "components/Library/LibraryLists.tsx",
    "components/Library/hooks/useLibraryData.ts",
    "app/(protected)/(app)/(account)/library/page.tsx",
    "components/RenderList/SyncCollectionClient.tsx",
    "components/Library/LibraryDragDrop.tsx",
    "components/Library/NewPlaylistButton.tsx",
    "components/Playlist/RenamePlaylistDialog.tsx",
    "components/MediaContextMenu/MediaContextMenu.tsx",
    "components/MediaContextMenu/actions/LibraryActions.tsx",
    "components/MediaContextMenu/actions/RemoveFromPlaylistAction.tsx",
    "components/LikeButton/LikeButton.tsx",
    "components/MediaContextMenu/actions/SongLikeAction.tsx",
    "components/MediaContextMenu/actions/CollectionLikeAction.tsx",
    "components/RenderList/SyncLikedClient.tsx",
    "app/(protected)/(app)/(account)/playlist/liked/page.tsx",
];

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    {
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    patterns: [RELATIVE_IMPORTS],
                },
            ],
            eqeqeq: ["error", "always"],
        },
    },
    {
        files: SYNC_MIGRATED,
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    paths: [
                        "@/lib/http",
                        "@/lib/api/browser",
                        "@/lib/api/server",
                        "@rockit/platform-browser/http",
                    ].map((name) => ({ name, message: NETWORK_IN_UI })),
                    patterns: [
                        RELATIVE_IMPORTS,
                        { group: ["@/http/*"], message: NETWORK_IN_UI },
                    ],
                },
            ],
        },
    },
    {
        files: ["**/*.{ts,tsx,mts,cts}"],
        rules: {
            "@typescript-eslint/explicit-function-return-type": [
                "error",
                { allowExpressions: true },
            ],
        },
    },
    // Override default ignores of eslint-config-next.
    globalIgnores([
        // Default ignores of eslint-config-next:
        ".next/**",
        "out/**",
        "build/**",
        "next-env.d.ts",
    ]),
]);

export default eslintConfig;
