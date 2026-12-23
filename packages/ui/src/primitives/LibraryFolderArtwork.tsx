"use client";

import { useId } from "react";
import { withAlpha } from "@rockit/theme";
import { Image, View } from "@rockit/ui/runtime";
import { Defs, LinearGradient, Path, Stop, Svg } from "@rockit/ui/streakSvg";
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
    { left: "9%", top: "16%", rotation: "-12deg" },
    { left: "29%", top: "10%", rotation: "2deg" },
    { left: "50%", top: "16%", rotation: "12deg" },
] as const;

export function LibraryFolderArtwork({
    covers,
    color,
}: {
    covers: readonly string[];
    color: string | null;
}) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, "");
    const theme = useDesignTheme();
    const tint = color ?? libraryFolderColors[0];
    const tiles =
        covers.length === 1
            ? [{ left: "29%", top: "10%", rotation: "-8deg" } as const]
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
            }}
        >
            <View
                style={{ position: "absolute", width: "100%", height: "100%" }}
            >
                <Svg width="100%" height="100%" viewBox="0 0 240 240">
                    <Path
                        d="M10 60 Q10 42 28 42 H75 C94 42 93 61 113 61 H212 Q230 61 230 79 V185 Q230 202 212 202 H28 Q10 202 10 184Z"
                        fill={tint}
                    />
                    <Path
                        d="M10 60 Q10 42 28 42 H75 C94 42 93 61 113 61 H212 Q230 61 230 79 V185 Q230 202 212 202 H28 Q10 202 10 184Z"
                        fill={theme.colors.backdrop}
                        fillOpacity={0.34}
                    />
                </Svg>
            </View>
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
                style={{ position: "absolute", width: "100%", height: "100%" }}
            >
                <Svg width="100%" height="100%" viewBox="0 0 240 240">
                    <Defs>
                        <LinearGradient
                            id={id}
                            x1="0%"
                            y1="0%"
                            x2="95%"
                            y2="100%"
                        >
                            <Stop
                                offset="0%"
                                stopColor={theme.colors["on-media"]}
                                stopOpacity={0.36}
                            />
                            <Stop
                                offset="52%"
                                stopColor={theme.colors["on-media"]}
                                stopOpacity={0.02}
                            />
                            <Stop
                                offset="100%"
                                stopColor={theme.colors.backdrop}
                                stopOpacity={0.22}
                            />
                        </LinearGradient>
                    </Defs>
                    <Path d={pocket} fill={tint} />
                    <Path
                        d={pocket}
                        fill={`url(#${id})`}
                        stroke={theme.colors["on-media"]}
                        strokeOpacity={0.27}
                        strokeWidth={1.2}
                    />
                </Svg>
            </View>
        </View>
    );
}

const pocket =
    "M5 132 Q3 115 21 115 H80 C101 115 104 99 126 99 H218 Q237 99 235 118 L229 187 Q227 205 208 205 H32 Q13 205 11 187Z";
