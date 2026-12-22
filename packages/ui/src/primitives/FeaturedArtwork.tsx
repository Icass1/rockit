"use client";

import { featuredArtworkSource } from "@rockit/ui/featuredAssets";
import {
    CalendarDays,
    ChartNoAxesColumnIncreasing,
    Disc3,
    Download,
    Globe,
    Heart,
    History,
    Music2,
} from "@rockit/ui/icons";
import { Image, Text, View } from "@rockit/ui/runtime";
import { useDesignTheme } from "@rockit/ui/theme";

/** Official RockIt artwork, bundled on native and hosted locally on each web origin. */
export function FeaturedArtwork({
    kind,
    uri,
    label,
    size,
    fluid = false,
    caption,
}: {
    kind: string;
    /** The artwork resized by the app, when it can. */
    uri?: string;
    label?: string;
    size?: number;
    fluid?: boolean;
    caption?: string;
}) {
    const theme = useDesignTheme();
    const length = size ?? theme.layout.artistArtwork;
    const Icon = featuredIcons.get(kind) ?? CalendarDays;
    const background = uri ? { uri } : featuredArtworkSource(kind);
    return (
        <View
            aria-hidden={label === undefined ? true : undefined}
            accessibilityRole={label === undefined ? undefined : "image"}
            accessibilityLabel={label}
            style={{
                width: fluid ? "100%" : length,
                height: fluid ? undefined : length,
                aspectRatio: 1,
                overflow: "hidden",
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.secondary,
                alignItems: "center",
                justifyContent: "center",
            }}
        >
            <Image
                source={background}
                defaultSource={background}
                resizeMode="cover"
                style={{ position: "absolute", width: "100%", height: "100%" }}
            />
            <View
                pointerEvents="none"
                style={{
                    position: "absolute",
                    top: 0,
                    right: 0,
                    bottom: 0,
                    left: 0,
                    alignItems: "center",
                    justifyContent: "center",
                    gap: length * 0.045,
                }}
            >
                {kind === "year-recap" ? (
                    <Text
                        style={{
                            color: theme.colors["on-media"],
                            fontSize: length * 0.23,
                            fontWeight: "700",
                        }}
                    >
                        {new Date().getFullYear() - 1}
                    </Text>
                ) : kind !== "last-month" ? (
                    <Icon
                        color={theme.colors["on-media"]}
                        size={length * (caption ? 0.3 : 0.45)}
                        fill={
                            kind === "liked" ? theme.colors["on-media"] : "none"
                        }
                    />
                ) : null}
                {caption && (
                    <Text
                        numberOfLines={1}
                        style={{
                            color: theme.colors["on-media"],
                            fontSize: length * 0.18,
                            fontWeight: "800",
                            letterSpacing: length * 0.012,
                            textTransform: "uppercase",
                        }}
                    >
                        {caption}
                    </Text>
                )}
            </View>
        </View>
    );
}

const featuredIcons = new Map([
    ["liked", Heart],
    ["recent-mix", History],
    ["latest-downloads", Download],
    ["most-listened", Disc3],
    ["spain", ChartNoAxesColumnIncreasing],
    ["global", Globe],
    ["new-music-spain", Music2],
]);
