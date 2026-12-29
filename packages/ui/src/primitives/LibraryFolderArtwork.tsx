"use client";

import { useId } from "react";
import { Image, View } from "@rockit/ui/runtime";
import { Defs, LinearGradient, Rect, Stop, Svg } from "@rockit/ui/streakSvg";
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

const COVER_SIZE = 53;

/** Left edge of each cover, by how many covers there are, as percentages. */
const coverOffsets: Readonly<Record<number, readonly number[]>> = {
    1: [23],
    2: [12, 35],
    3: [9, 23, 37],
    4: [7, 18, 29, 40],
};

/** An opaque part of the folder, tinted over the page background. */
function FolderPart({
    tint,
    strength,
    left,
    top,
    width,
    height,
}: {
    tint: string;
    strength: number;
    left: number;
    top: number;
    width: number;
    height: number;
}) {
    const theme = useDesignTheme();
    const id = "folder" + useId().replace(/:/g, "");
    const [first, middle, last, angle] = tint.split(":");
    const radians = (Number(angle ?? 90) * Math.PI) / 180;
    const dx = Math.sin(radians),
        dy = -Math.cos(radians);
    const length = Math.abs(dx * width) + Math.abs(dy * height);
    const x = (dx * length) / width / 2,
        y = (dy * length) / height / 2;
    const alpha = (hex: string) =>
        strength * (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1);
    return (
        <View
            style={{
                position: "absolute",
                left: `${left}%`,
                top: `${top}%`,
                width: `${width}%`,
                height: `${height}%`,
                overflow: "hidden",
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.background,
            }}
        >
            {middle ? (
                <Svg width="100%" height="100%">
                    <Defs>
                        <LinearGradient
                            id={id}
                            x1={0.5 - x}
                            y1={0.5 - y}
                            x2={0.5 + x}
                            y2={0.5 + y}
                        >
                            {[first, middle, last].map((hex, i) => (
                                <Stop
                                    key={i}
                                    offset={i / 2}
                                    stopColor={hex.slice(0, 7)}
                                    stopOpacity={alpha(hex)}
                                />
                            ))}
                        </LinearGradient>
                    </Defs>
                    <Rect
                        width="100%"
                        height="100%"
                        fill={"url(#" + id + ")"}
                    />
                </Svg>
            ) : (
                <View
                    style={{
                        width: "100%",
                        height: "100%",
                        backgroundColor: first.slice(0, 7),
                        opacity: alpha(first),
                    }}
                />
            )}
        </View>
    );
}

/** A square the size of any other cover: a folder with covers sticking out of it. */
export function LibraryFolderArtwork({
    covers,
    color,
}: {
    covers: readonly string[];
    color: string | null;
}) {
    const theme = useDesignTheme();
    const tint = color ?? libraryFolderColors[0];
    const shown = covers.slice(0, 4);
    const offsets = coverOffsets[shown.length] ?? [];
    return (
        <View
            aria-hidden
            style={{
                position: "relative",
                width: "100%",
                aspectRatio: 1,
                overflow: "hidden",
                borderRadius: theme.radius.md,
            }}
        >
            <FolderPart
                tint={tint}
                strength={0.6}
                left={7}
                top={9}
                width={36}
                height={14}
            />
            <FolderPart
                tint={tint}
                strength={0.6}
                left={7}
                top={15}
                width={86}
                height={74}
            />
            {shown
                .map((uri, index) => (
                    <View
                        key={uri}
                        style={{
                            position: "absolute",
                            left: `${offsets[index]}%`,
                            top: `${20 + (index % 2) * 3}%`,
                            width: `${COVER_SIZE}%`,
                            height: `${COVER_SIZE}%`,
                            overflow: "hidden",
                            borderRadius: theme.radius.sm,
                            backgroundColor: theme.colors.background,
                            transform: [
                                {
                                    rotate: `${(index - (shown.length - 1) / 2) * 4}deg`,
                                },
                            ],
                        }}
                    >
                        <Image
                            alt=""
                            source={{ uri }}
                            resizeMode="cover"
                            style={{ width: "100%", height: "100%" }}
                        />
                    </View>
                ))
                // The first cover is drawn last, in front of the others.
                .reverse()}
            <FolderPart
                tint={tint}
                strength={0.92}
                left={4}
                top={52}
                width={92}
                height={39}
            />
        </View>
    );
}
