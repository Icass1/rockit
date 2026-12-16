// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");
const path = require("path");

const RELATIVE_IMPORTS = {
    group: ["./", "../"],
    message:
        "Relative imports are not allowed. Use absolute imports instead (e.g., @/components/..., @/lib/...)",
};

const NETWORK_IN_UI =
    "Screens of features on the sync engine read selectors and call domain commands; they never call the network.";

/** Files of features moved to the sync engine: they may not import the HTTP client. */
const SYNC_MIGRATED = [
    "components/Sync/**",
    "app/(app)/library.tsx",
    "app/(app)/album/[publicId].tsx",
    "app/(app)/playlist/[publicId].tsx",
    "components/Library/LibraryScreen.tsx",
    "components/RenderList/SyncCollectionScreen.tsx",
    "components/Radio/RadioScreen.tsx",
];

module.exports = defineConfig([
    {
        ignores: [
            "**/*.json",
            "dist/**",
            ".expo/**",
            "android/**",
            "ios/**",
            "node_modules/**",
        ],
    },
    expoConfig,
    {
        files: ["**/*.js", "**/*.cjs"],
        languageOptions: {
            globals: {
                __dirname: "readonly",
                require: "readonly",
                module: "readonly",
            },
        },
    },
    {
        ignores: ["dist/*"],
        languageOptions: {
            parserOptions: {
                project: [
                    path.resolve(__dirname, "./tsconfig.json"),
                    path.resolve(__dirname, "./tsconfig.web.json"),
                ],
                tsconfigRootDir: __dirname,
            },
        },
        rules: {
            "import/no-unresolved": [
                "error",
                {
                    caseSensitive: false,
                },
            ],
            "no-restricted-imports": [
                "error",
                {
                    patterns: [RELATIVE_IMPORTS],
                },
            ],
        },
        settings: {
            "import/resolver": [
                {
                    typescript: {
                        extensions: [
                            ".native.ts",
                            ".native.tsx",
                            ".web.ts",
                            ".web.tsx",
                            ".ts",
                            ".tsx",
                            ".js",
                            ".json",
                        ],
                        project: [
                            path.resolve(__dirname, "./tsconfig.json"),
                            path.resolve(__dirname, "./tsconfig.web.json"),
                        ],
                    },
                },
                {
                    node: {
                        extensions: [
                            ".native.ts",
                            ".native.tsx",
                            ".web.ts",
                            ".web.tsx",
                            ".js",
                            ".jsx",
                            ".ts",
                            ".tsx",
                            ".mjs",
                        ],
                    },
                },
            ],
        },
    },
    {
        files: SYNC_MIGRATED,
        rules: {
            "no-restricted-imports": [
                "error",
                {
                    paths: ["@/lib/http", "@/lib/api"].map((name) => ({
                        name,
                        message: NETWORK_IN_UI,
                    })),
                    patterns: [RELATIVE_IMPORTS],
                },
            ],
        },
    },
]);
