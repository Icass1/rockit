import {
    streakCosmicKind,
    streakCosmicPalette,
    streakCountColor,
    streakFlameFrame,
    streakFlamePalette,
    streakFlameStage,
} from "@rockit/ui/headless/streakArtwork";
import { createDesignTheme } from "@rockit/ui/theme";
import { expect, it } from "vitest";

it("has fifteen distinct two-day stages and keeps the final frame from day 29 through day 60", () => {
    const frames = new Set<string>();
    for (let stage = 0; stage < 15; stage++) {
        const firstDay = stage * 2 + 1;
        const frame = streakFlameFrame(firstDay, 640);
        expect(streakFlameStage(firstDay)).toBe(stage);
        expect(streakFlameStage(firstDay + 1)).toBe(stage);
        expect(streakFlameFrame(firstDay + 1, 640)).toEqual(frame);
        expect(streakFlamePalette(firstDay + 1)).toEqual(
            streakFlamePalette(firstDay)
        );
        frames.add(frame.outer);
    }
    expect(frames.size).toBe(15);
    for (const day of [31, 60]) {
        expect(streakFlameFrame(day, 1370)).toEqual(streakFlameFrame(30, 1370));
    }
});

it("grows again within each new flame color", () => {
    const bands = [
        [61, 89],
        [90, 119],
        [120, 179],
        [180, 364],
    ];
    const glows = new Set([streakFlamePalette(60).glow]);
    const maxHeight = streakFlamePalette(60).height;
    for (const [first, last] of bands) {
        const firstFrame = streakFlamePalette(first);
        const lastFrame = streakFlamePalette(last);
        expect(firstFrame.glow).toBe(lastFrame.glow);
        expect(firstFrame.height).toBeLessThan(lastFrame.height);
        expect(lastFrame.height).toBe(maxHeight);
        for (let day = first; day < last; day++) {
            expect(streakFlameStage(day)).toBeLessThanOrEqual(
                streakFlameStage(day + 1)
            );
        }
        glows.add(firstFrame.glow);
    }
    expect(glows.size).toBe(bands.length + 1);
});

it("switches from flame to comet, orbit and galaxy at the yearly milestones", () => {
    expect(streakCosmicKind(364)).toBeUndefined();
    expect(streakCosmicKind(365)).toBe("comet");
    expect(streakCosmicKind(729)).toBe("comet");
    expect(streakCosmicKind(730)).toBe("orbit");
    expect(streakCosmicKind(1094)).toBe("orbit");
    expect(streakCosmicKind(1095)).toBe("galaxy");
    expect(streakCosmicKind(1500)).toBe("galaxy");
});

it.each([
    ["comet", 365],
    ["orbit", 730],
    ["galaxy", 1095],
] as const)(
    "changes the %s artwork palette every 120 days for two steps",
    (kind, first) => {
        const initial = streakCosmicPalette(first, kind);
        const second = streakCosmicPalette(first + 120, kind);
        const final = streakCosmicPalette(first + 240, kind);
        expect(streakCosmicPalette(first + 119, kind)).toBe(initial);
        expect(streakCosmicPalette(first + 239, kind)).toBe(second);
        expect(streakCosmicPalette(first + 360, kind)).toBe(final);
        expect(new Set([initial.color, second.color, final.color]).size).toBe(
            3
        );
    }
);

it.each(["dark", "light"] as const)(
    "keeps the streak count fixed within each artwork tier in %s mode",
    (mode) => {
        const theme = createDesignTheme(mode);
        const bands = [
            [1, 60],
            [61, 89],
            [90, 119],
            [120, 179],
            [180, 364],
            [365, 484],
            [485, 604],
            [605, 729],
            [730, 849],
            [850, 969],
            [970, 1094],
            [1095, 1214],
            [1215, 1334],
            [1335, 1500],
        ];
        const colors = bands.map(([first, last]) => {
            const color = streakCountColor(first, theme);
            expect(streakCountColor(last, theme)).toBe(color);
            return color;
        });
        expect(colors[0]).toBe(theme.colors["streak-foreground"]);
        expect(new Set(colors).size).toBe(bands.length);
    }
);

it("keeps the fire grounded while higher streaks grow and shed attached tongues", () => {
    const seed = streakFlameFrame(1, 200);
    const blaze = streakFlameFrame(14, 200);
    expect(seed.outer).toMatch(/^M50 85/);
    expect(blaze.outer).toMatch(/^M50 85/);
    expect(seed.outer.match(/M/g)).toHaveLength(1);
    expect(blaze.outer.match(/M/g)!.length).toBeGreaterThan(1);
    expect(streakFlameFrame(14, 0).sparks).toBe("");
    expect(
        Array.from({ length: 24 }, (_, index) =>
            streakFlameFrame(14, index * 125)
        ).some((frame) => frame.sparks)
    ).toBe(true);
});

it("uses a warmer palette and finite animated paths through all stages", () => {
    expect(streakFlamePalette(3).body).not.toEqual(streakFlamePalette(14).body);
    for (let days = 1; days <= 29; days += 2) {
        const first = streakFlameFrame(days, 0);
        expect(streakFlameFrame(days, 221).outer).not.toBe(first.outer);
        for (let time = 0; time <= 12_000; time += 137) {
            const frame = streakFlameFrame(days, time);
            expect(
                `${frame.outer}${frame.inner}${frame.core}${frame.highlight}${frame.sparks}`
            ).not.toMatch(/NaN|Infinity/);
        }
    }
});
