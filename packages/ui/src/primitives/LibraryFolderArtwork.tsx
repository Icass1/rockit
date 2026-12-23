"use client";

import { withAlpha } from "@rockit/theme";
import { Image, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

export const libraryFolderColors = [
    "#ec167d",
    "#f18b49",
    "#d5a231",
    "#38a682",
    "#359ed4",
    "#596bdb",
    "#965cdb",
    "#757888",
] as const;

const coverPositions = [
    { left: "9%", top: "21%", rotation: "-12deg" },
    { left: "29%", top: "15%", rotation: "2deg" },
    { left: "50%", top: "22%", rotation: "12deg" },
] as const;

export function LibraryFolderArtwork({
    covers,
    color,
}: {
    covers: readonly string[];
    color: string | null;
}) {
    const theme = useDesignTheme();
    const tint = color ?? libraryFolderColors[0];
    const tiles =
        covers.length === 1
            ? [{ left: "29%", top: "15%", rotation: "-8deg" } as const]
            : covers.length === 2
              ? ([
                    { left: "16%", top: "18%", rotation: "-10deg" },
                    { left: "43%", top: "17%", rotation: "10deg" },
                ] as const)
              : coverPositions;
    return (
        <View
            aria-hidden
            style={{
                position: "relative",
                width: "100%",
                aspectRatio: 1,
                borderRadius: theme.radius.md,
                backgroundColor: withAlpha(tint, 0.09),
            }}
        >
            <View
                style={{
                    position: "absolute",
                    left: "7%",
                    top: "17%",
                    width: "34%",
                    height: "18%",
                    borderRadius: theme.radius.md,
                    backgroundColor: withAlpha(tint, 0.75),
                }}
            />
            <View
                style={{
                    position: "absolute",
                    left: "7%",
                    right: "7%",
                    top: "25%",
                    bottom: "15%",
                    borderRadius: theme.radius.md,
                    backgroundColor: withAlpha(tint, 0.45),
                }}
            />
            {covers.slice(0, 3).map((uri, index) => {
                const tile = tiles[index];
                return (
                    <Image
                        key={uri}
                        source={{ uri }}
                        resizeMode="cover"
                        style={{
                            position: "absolute",
                            left: tile.left,
                            top: tile.top,
                            width: "41%",
                            aspectRatio: 1,
                            backgroundColor: theme.colors.background,
                            borderRadius: theme.radius.sm,
                            borderWidth: 1,
                            borderColor: withAlpha(
                                theme.colors["on-media"],
                                0.25
                            ),
                            transform: [{ rotate: tile.rotation }],
                        }}
                    />
                );
            })}
            <View
                style={{
                    position: "absolute",
                    left: "7%",
                    right: "7%",
                    top: "49%",
                    bottom: "15%",
                    borderRadius: theme.radius.md,
                    backgroundColor: tint,
                    borderTopWidth: 1,
                    borderColor: withAlpha(theme.colors["on-media"], 0.3),
                }}
            />
        </View>
    );
}
