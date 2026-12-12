const preset = require("@react-native/jest-preset");

module.exports = {
    ...preset,
    rootDir: __dirname,
    testMatch: ["<rootDir>/tests/frontend/native/**/*.test.tsx"],
    maxWorkers: 2,
    moduleNameMapper: {
        ...preset.moduleNameMapper,
        "^@mobile/(.*)$": "<rootDir>/apps/mobile/$1",
        "^expo-asset$": "<rootDir>/apps/mobile/node_modules/expo-asset",
        "^expo-file-system$":
            "<rootDir>/apps/mobile/node_modules/expo-file-system",
        "^react-native-webview$":
            "<rootDir>/apps/mobile/node_modules/react-native-webview",
        "^react-native-svg$":
            "<rootDir>/apps/mobile/node_modules/react-native-svg",
        "^@/assets/medals/viewer.html$":
            "<rootDir>/tests/frontend/fixtures/nativeMedalAsset.cjs",
        "^@/lib/miniPlayerSwipe$":
            "<rootDir>/apps/mobile/lib/miniPlayerSwipe.ts",
        "^@/lib/http$": "<rootDir>/apps/mobile/lib/http.native.ts",
        "^@/lib/managers/vocabularyManager$":
            "<rootDir>/apps/mobile/lib/managers/vocabularyManager.ts",
        "^@/lib/toasterManager$": "<rootDir>/apps/mobile/lib/toasterManager.ts",
        "^@/lib/api$": "<rootDir>/apps/mobile/lib/api.native.ts",
        "^@/(.*)$": "<rootDir>/packages/shared/src/$1",
        "^@rockit/ui/runtime$": "<rootDir>/packages/ui/src/runtime.native.ts",
        "^@rockit/ui/streakSvg$":
            "<rootDir>/packages/ui/src/streakSvg.native.ts",
        "^@rockit/ui$": "<rootDir>/packages/ui/src/index.ts",
        "^@rockit/ui/primitives/ExplicitBadge$":
            "<rootDir>/packages/ui/src/primitives/ExplicitBadge.native.tsx",
        "^@rockit/ui/primitives/EmblemInspector$":
            "<rootDir>/packages/ui/src/primitives/EmblemInspector.native.tsx",
        "^@rockit/ui/(.*)$": "<rootDir>/packages/ui/src/$1",
        "^@rockit/theme/tokens$": "<rootDir>/packages/theme/src/tokens.json",
        "^@rockit/theme$": "<rootDir>/packages/theme/src/index.ts",
    },
    transform: Object.fromEntries(
        Object.entries(preset.transform).map(([pattern, transformer]) => [
            pattern,
            transformer === "babel-jest"
                ? [
                      "babel-jest",
                      {
                          presets: [
                              require.resolve("@react-native/babel-preset", {
                                  paths: [
                                      require.resolve("react-native/package.json"),
                                  ],
                              }),
                          ],
                          babelrc: false,
                          configFile: false,
                      },
                  ]
                : transformer,
        ])
    ),
    transformIgnorePatterns: [
        "node_modules/(?!((jest-)?react-native|@react-native(-community)?|[.]pnpm|test-renderer|nanostores)/)",
    ],
};
