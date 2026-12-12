const { withFinalizedMod } = require("expo/config-plugins");
const fs = require("node:fs/promises");
const path = require("node:path");

// Keep the launcher artwork at 66% of its previous size, including themed icons.
const launcherIcon = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/iconBackground"/>
    <foreground>
        <inset android:drawable="@mipmap/ic_launcher_foreground" android:inset="17%"/>
    </foreground>
    <monochrome>
        <inset android:drawable="@mipmap/ic_launcher_monochrome" android:inset="17%"/>
    </monochrome>
</adaptive-icon>
`;

module.exports = (config) =>
    withFinalizedMod(config, [
        "android",
        async (modConfig) => {
            // Apply after Expo generates icons so prebuild preserves the padding.
            const iconDirectory = path.join(
                modConfig.modRequest.platformProjectRoot,
                "app/src/main/res/mipmap-anydpi-v26"
            );
            await fs.mkdir(iconDirectory, { recursive: true });
            for (const name of ["ic_launcher.xml", "ic_launcher_round.xml"]) {
                await fs.writeFile(
                    path.join(iconDirectory, name),
                    launcherIcon
                );
            }
            return modConfig;
        },
    ]);
