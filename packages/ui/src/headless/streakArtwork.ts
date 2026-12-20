import type { DesignTheme } from "@rockit/ui/theme";

const center = 50;
const base = 85;
const lastStage = 14;

type FlareProfile = {
    side: number;
    period: number;
    phase: number;
    reach: number;
    size: number;
};

type StreakPreset = {
    stage: number;
    width: number;
    height: number;
    pulse: number;
    rolls: number;
    sparks: number;
    phase: number;
    speed: number;
    flares: FlareProfile[];
};

const presets: StreakPreset[] = [
    {
        stage: 0,
        width: 10,
        height: 34,
        pulse: 0.29,
        rolls: 1,
        sparks: 0,
        phase: 110,
        speed: 1,
        flares: [],
    },
    {
        stage: 2,
        width: 15,
        height: 47,
        pulse: 0.49,
        rolls: 2,
        sparks: 1,
        phase: 318,
        speed: 1.02,
        flares: [
            { side: 0, period: 1290, phase: 0.1, reach: 0.56, size: 0.31 },
        ],
    },
    {
        stage: 4,
        width: 18.5,
        height: 58,
        pulse: 0.73,
        rolls: 3,
        sparks: 3,
        phase: 455,
        speed: 1.04,
        flares: [
            { side: 0, period: 1160, phase: 0.1, reach: 0.44, size: 0.22 },
            { side: -1, period: 1010, phase: 0.14, reach: 0.84, size: 0.4 },
            { side: 1, period: 1270, phase: 0.63, reach: 0.73, size: 0.32 },
        ],
    },
    {
        stage: 6,
        width: 20.5,
        height: 65,
        pulse: 1,
        rolls: 4,
        sparks: 6,
        phase: 202,
        speed: 1.09,
        flares: [
            { side: 0, period: 630, phase: 0.77, reach: 0.59, size: 0.3 },
            { side: -1, period: 890, phase: 0.13, reach: 1.04, size: 0.44 },
            { side: 1, period: 1170, phase: 0.5, reach: 0.94, size: 0.46 },
        ],
    },
    {
        stage: lastStage,
        width: 22,
        height: 66.5,
        pulse: 1.12,
        rolls: 4,
        sparks: 7,
        phase: 260,
        speed: 1.49,
        flares: [
            { side: 0, period: 610, phase: 0.72, reach: 0.68, size: 0.34 },
            { side: -1, period: 875, phase: 0.16, reach: 1.08, size: 0.47 },
            { side: 1, period: 1125, phase: 0.49, reach: 1.01, size: 0.48 },
        ],
    },
];

export function streakFlameStage(days: number): number {
    const index = lateStreakPalettes.findIndex(({ from }) => days >= from);
    if (index < 0) {
        return Math.max(0, Math.min(lastStage, Math.floor((days - 1) / 2)));
    }

    const { from } = lateStreakPalettes[index];
    const next =
        lateStreakPalettes[index - 1]?.from ?? cosmicStreakStartDays.comet;
    const growthDays = Math.min(60, next - from);
    const startStage = 8;
    const step = Math.floor(
        ((days - from) * (lastStage - startStage + 1)) / growthDays
    );
    return Math.min(lastStage, startStage + step);
}

const mix = (a: number, b: number, fraction: number): number =>
    a + (b - a) * fraction;
const clamp = (n: number): number => Math.max(0, Math.min(1, n));

// Precompute each two-day step. Between presets, new tongues fade in instead of
// appearing fully formed and existing tongues keep their place around the axis.
const tiers = Array.from({ length: lastStage + 1 }, (_, stage) => {
    const nextIndex = presets.findIndex((preset) => preset.stage >= stage);
    const next = presets[nextIndex];
    const previous = presets[Math.max(0, nextIndex - 1)];
    const part =
        next === previous
            ? 0
            : (stage - previous.stage) / (next.stage - previous.stage);
    const blend = (from: number, to: number) => mix(from, to, part);

    return {
        width: blend(previous.width, next.width),
        height: blend(previous.height, next.height),
        pulse: blend(previous.pulse, next.pulse),
        rolls: Math.round(blend(previous.rolls, next.rolls)),
        sparks: Math.round(blend(previous.sparks, next.sparks)),
        phase: blend(previous.phase, next.phase),
        speed: blend(previous.speed, next.speed),
        flares: next.flares.map((flare, index) => {
            const from = previous.flares[index];
            return {
                side: flare.side,
                period: blend(from?.period ?? flare.period, flare.period),
                phase: blend(from?.phase ?? flare.phase, flare.phase),
                reach: blend(from?.reach ?? flare.reach, flare.reach),
                size: blend(from?.size ?? flare.size, flare.size),
                gain: from ? 1 : part,
            };
        }),
    };
});

const point = (x: number, y: number): string =>
    `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;

function smooth(start: number, end: number, value: number): number {
    const fraction = clamp((value - start) / (end - start));
    return fraction * fraction * (3 - 2 * fraction);
}

function bell(position: number, at: number, spread: number): number {
    return Math.exp(-Math.pow((position - at) / spread, 2));
}

function crossSection(u: number): number {
    const foot = Math.min(1, u / 0.18);
    const shoulder = 1 + 0.21 * bell(u, 0.36, 0.22);
    return Math.sqrt(foot * (2 - foot)) * Math.pow(1 - u, 0.83) * shoulder;
}

/** Smooth closed contour, sampled bottom to tip and back to the same foot. */
function contour(
    bottom: number,
    height: number,
    sample: (u: number) => { x: number; left: number; right: number },
    steps: number
): string {
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let step = 0; step <= steps; step++) {
        const u = step / steps;
        const { x, left: l, right: r } = sample(u);
        const y = bottom - height * u;
        left.push([x - l, y]);
        right.push([x + r, y]);
    }
    let d = `M${point(...left[0])}`;
    for (const edge of [left, right.reverse()]) {
        for (let i = 1; i < steps; i++) {
            const [x, y] = edge[i];
            const [nextX, nextY] = edge[i + 1];
            d += `Q${point(x, y)} ${point((x + nextX) / 2, (y + nextY) / 2)}`;
        }
        d += `L${point(...edge[steps])}`;
    }
    return d + "Z";
}

function liveFlare(
    { side, period, phase, reach, size, gain }: FlareProfile & { gain: number },
    t: number
) {
    const cycle = t / period + phase;
    const age = cycle % 1;
    return {
        side: side || (Math.floor(cycle) % 2 === 0 ? 1 : -1),
        strength:
            smooth(0.04, 0.31, age) * (1 - smooth(0.46, 0.96, age)) * gain,
        height: reach * (0.39 + 0.61 * smooth(0.045, 0.58, age)),
        size,
    };
}

function flareContour(
    { side, strength, height, size }: ReturnType<typeof liveFlare>,
    peak: number,
    width: number,
    axis: (u: number) => number,
    edge: (u: number, side: number) => number,
    inner = false
): string {
    const start = inner ? 0.12 : 0.072;
    const end = Math.max(
        start + 0.01,
        Math.min(0.985, height * (inner ? 0.91 : 1))
    );
    const rootOffset = edge(start, side) * (inner ? 0.61 : 0.67);
    const hotLift = smooth(0.56, 0.92, end);
    const tipOffset = Math.min(
        width * 0.62,
        edge(end, side) + width * strength * (0.13 + hotLift * 0.36)
    );

    return contour(
        base - start * peak,
        (end - start) * peak,
        (q) => {
            const u = mix(start, end, q);
            const billow =
                Math.sin(Math.PI * Math.pow(q, 0.76)) * 0.33 * width * strength;
            const bend =
                mix(rootOffset, tipOffset, smooth(0.18, 1, q)) + billow;
            const half =
                width * size * strength * crossSection(q) * (inner ? 0.72 : 1);
            const clearance =
                width * strength * (0.23 + hotLift * 0.2) * smooth(0.63, 1, q);
            const attached = Math.min(
                bend,
                edge(u, side) + half * 0.79 + clearance
            );
            return { x: axis(u) + side * attached, left: half, right: half };
        },
        12
    );
}

/** All renderers use the same small vector frame, including the preview canvas. */
export function streakFlameFrame(days: number, elapsed: number) {
    const tier = tiers[streakFlameStage(days)];
    const { width, height, pulse } = tier;
    const t = elapsed * tier.speed + tier.phase;
    const flares = tier.flares.map((profile) => liveFlare(profile, t));
    const drive = Math.min(
        1,
        flares.reduce((sum, flare) => sum + flare.strength * flare.height, 0)
    );
    const rolls = Array.from({ length: tier.rolls }, (_, index) => {
        const period = [975, 1270, 842, 1115][index];
        const age = (t / period + index * 0.317) % 1;
        return {
            side: index % 2 === 0 ? -1 : 1,
            at: 0.19 + age * 0.74,
            strength:
                smooth(0.04, 0.25, age) * (1 - smooth(0.59, 1, age)) * pulse,
        };
    });
    const airflow = Math.sin(t / 302 + 0.33);
    const peak =
        height *
        (1 +
            (0.033 + pulse * 0.071) *
                (Math.sin(t / 153) * 0.63 + Math.sin(t / 88 + 0.6) * 0.37) +
            drive * pulse * 0.087);
    const axis = (u: number): number => {
        const twist =
            0.27 * Math.sin(t / 166 - u * 6.4) +
            0.073 * Math.sin(t / 87 - u * 11 + 1.4);
        return (
            center +
            width * Math.pow(u, 1.42) * (airflow * 0.38 + twist * pulse)
        );
    };
    const edge = (u: number, side: number): number => {
        let fold = 0;
        for (const roll of rolls) {
            const expansion = bell(u, roll.at, 0.121);
            const neck = bell(u, roll.at - 0.115, 0.067);
            fold +=
                roll.strength *
                (side === roll.side ? 1 : 0.24) *
                (0.23 * expansion - 0.58 * neck);
        }
        return (
            width *
            crossSection(u) *
            Math.max(0.38, 1 + smooth(0.14, 0.35, u) * fold)
        );
    };

    let outer = contour(
        base,
        peak,
        (u) => ({
            x: axis(u),
            left: edge(u, -1),
            right: edge(u, 1),
        }),
        20
    );
    const innerHeight = peak * (0.78 + Math.sin(t / 178 + 0.9) * 0.046);
    let inner = contour(
        base - 0.7,
        innerHeight,
        (u) => {
            const sourceHeight = (u * innerHeight) / peak;
            const section = crossSection(u) * (0.77 - 0.12 * u);
            const offset =
                width * Math.sin(t / 147 - u * 5.2 + 0.7) * section * 0.12;
            return {
                x: axis(sourceHeight) + offset,
                left:
                    edge(sourceHeight, -1) * 0.64 * (1 - u) +
                    width * section * u,
                right:
                    edge(sourceHeight, 1) * 0.7 * (1 - u) + width * section * u,
            };
        },
        16
    );

    // Each flare is rooted at the edge of the same convective column.
    for (const flare of flares) {
        if (flare.strength <= 0.015) continue;
        outer += flareContour(flare, peak, width, axis, edge);
        inner += flareContour(flare, peak, width, axis, edge, true);
    }

    const coreHeight =
        peak * (0.31 + Math.sin(t / 166 + 0.6) * 0.032 + drive * 0.042);
    const core = contour(
        base - 1.25,
        coreHeight,
        (u) => {
            const x =
                axis((u * coreHeight) / peak) -
                width * Math.sin(u * 2.6 - t / 210) * u * 0.13;
            const narrow = width * 0.52 * crossSection(u);
            return { x, left: narrow, right: narrow * (1 - u * 0.21) };
        },
        10
    );
    const highlight = contour(
        base - 1.6,
        coreHeight * 0.54,
        (u) => {
            const x = axis((u * coreHeight * 0.54) / peak) + width * u * 0.1;
            const narrow = width * 0.31 * crossSection(u);
            return { x, left: narrow, right: narrow };
        },
        8
    );

    let sparks = "";
    const tipX = axis(1);
    for (let index = 0; elapsed > 0 && index < tier.sparks; index++) {
        const period = 1120 + ((index * 163) % 570);
        const age = (t / period + index * 0.382 + 0.69) % 1;
        const opacity =
            smooth(0.025, 0.17, age) * (1 - smooth(0.48, 0.97, age));
        if (opacity < 0.15) continue;
        const side = index % 2 ? 1 : -1;
        const drift = Math.sin(age * 4.8 + index) * width * 0.11 * age;
        const x =
            mix(center, tipX, 0.64 + age * 0.36) +
            side * width * (0.31 - 0.15 * age) +
            drift;
        const y = base - height * (0.67 + 0.45 * age) - (index % 3) * 2.1;
        const size =
            (1.42 - age * 0.74) * (index % 3 === 0 ? 1.23 : 0.9) * opacity;
        sparks += `M${point(x, y)}Q${point(x + size, y + size)} ${point(x, y + size * 2.6)}
          Q${point(x - size * 0.7, y + size)} ${point(x, y)}Z`;
    }
    return { outer, inner, core, highlight, sparks, drive };
}

const lateStreakPalettes = [
    {
        from: 180,
        countColor: { dark: "#f1f8ff", light: "#4b5491" },
        edge: ["#e6f4ff", "#8ba9ff", "#4c4ed2"],
        body: ["#f1f8ff", "#aac5ff", "#727aff"],
        core: ["#e9efff", "#f7faff", "#ffffff"],
        highlight: ["#e6efff", "#ffffff"],
        spark: "#d9e8ff",
        glow: "#879dff",
    },
    {
        from: 120,
        countColor: { dark: "#ff98da", light: "#9f225f" },
        edge: ["#ff98da", "#e735a6", "#9d197f"],
        body: ["#ffb1e3", "#f766bc", "#cb339e"],
        core: ["#ffa7de", "#ffd0f0", "#fff4fb"],
        highlight: ["#ffcdf2", "#fff4fb"],
        spark: "#ff9edb",
        glow: "#f03da8",
    },
    {
        from: 90,
        countColor: { dark: "#c59cff", light: "#6330a4" },
        edge: ["#c59cff", "#8c54e9", "#5029a9"],
        body: ["#dbc1ff", "#ae75ff", "#7942df"],
        core: ["#dabbff", "#ead8ff", "#fff5ff"],
        highlight: ["#ecdbff", "#fff5ff"],
        spark: "#d0a6ff",
        glow: "#935cff",
    },
    {
        from: 61,
        countColor: { dark: "#8ce9ff", light: "#18568c" },
        edge: ["#8ce9ff", "#348ff2", "#2349bf"],
        body: ["#b2f3ff", "#62c7ff", "#447fef"],
        core: ["#baf3ff", "#e4faff", "#f8ffff"],
        highlight: ["#d9f9ff", "#f8ffff"],
        spark: "#9ce3ff",
        glow: "#399dff",
    },
];

const cosmicStreakStartDays = {
    galaxy: 1095,
    orbit: 730,
    comet: 365,
};

type CosmicKind = keyof typeof cosmicStreakStartDays;

const cosmicStreakPalettes = {
    comet: [
        {
            highlight: "#fff9e6",
            light: "#ffdda0",
            color: "#ff986f",
            shade: "#ff7895",
            glow: "#ff689c",
            countColor: { dark: "#ffdbab", light: "#994219" },
        },
        {
            highlight: "#f0ffff",
            light: "#a3f7ef",
            color: "#49dccc",
            shade: "#3694ce",
            glow: "#44bdda",
            countColor: { dark: "#a3f7ef", light: "#126462" },
        },
        {
            highlight: "#fff3f9",
            light: "#ffbbe2",
            color: "#ff80b6",
            shade: "#d55099",
            glow: "#f163a7",
            countColor: { dark: "#ffbbe2", light: "#973064" },
        },
    ],
    orbit: [
        {
            highlight: "#fff1fa",
            light: "#ff9bd1",
            color: "#bc318f",
            shade: "#572252",
            glow: "#ffaddc",
            countColor: { dark: "#ffafd9", light: "#982761" },
        },
        {
            highlight: "#effffe",
            light: "#86ebf8",
            color: "#278ea9",
            shade: "#215174",
            glow: "#87f0f1",
            countColor: { dark: "#9ceefa", light: "#145b76" },
        },
        {
            highlight: "#fffae5",
            light: "#f8d17d",
            color: "#cb7d29",
            shade: "#744828",
            glow: "#ffda8f",
            countColor: { dark: "#ffdc94", light: "#86520e" },
        },
    ],
    galaxy: [
        {
            highlight: "#fff0ff",
            light: "#f29de6",
            color: "#b79bff",
            shade: "#878cff",
            glow: "#926aff",
            countColor: { dark: "#d8c7ff", light: "#622ba1" },
        },
        {
            highlight: "#efffff",
            light: "#94f6ed",
            color: "#6bd9f7",
            shade: "#638dff",
            glow: "#428cdd",
            countColor: { dark: "#a9f2ff", light: "#225a97" },
        },
        {
            highlight: "#fff2e8",
            light: "#ffc391",
            color: "#ff93b9",
            shade: "#c784ff",
            glow: "#e06cb6",
            countColor: { dark: "#ffc5d4", light: "#983b70" },
        },
    ],
};

export function streakCosmicPalette(days: number, kind: CosmicKind) {
    const palettes = cosmicStreakPalettes[kind];
    const elapsedDays = Math.max(0, days - cosmicStreakStartDays[kind]);
    const stage = Math.min(palettes.length - 1, Math.floor(elapsedDays / 120));
    return palettes[stage];
}

export function streakCosmicKind(days: number) {
    if (days >= cosmicStreakStartDays.galaxy) return "galaxy";
    if (days >= cosmicStreakStartDays.orbit) return "orbit";
    if (days >= cosmicStreakStartDays.comet) return "comet";
    return undefined;
}

export function streakCountColor(days: number, theme: DesignTheme): string {
    const cosmic = streakCosmicKind(days);
    const milestone = cosmic
        ? streakCosmicPalette(days, cosmic)
        : lateStreakPalettes.find(({ from }) => days >= from);
    return (
        milestone?.countColor[theme.mode] ?? theme.colors["streak-foreground"]
    );
}

export function streakFlamePalette(days: number) {
    const level = streakFlameStage(days);
    const heat = Math.pow(level / lastStage, 0.82);
    const color = (
        start: number,
        end: number,
        saturation: number,
        lightness: number
    ) =>
        `hsl(${Math.round(mix(start, end, heat))}, ${saturation}%, ${lightness}%)`;
    const { width, height } = tiers[level];
    const milestone = lateStreakPalettes.find(({ from }) => days >= from);
    if (milestone) {
        const { edge, body, core, highlight, spark, glow } = milestone;
        return { width, height, edge, body, core, highlight, spark, glow };
    }
    return {
        width,
        height,
        edge: [
            color(22, 16, 99, 61),
            color(16, 10, 98, 51),
            color(12, 7, 91, 35),
        ],
        body: [
            color(27, 20, 100, 57),
            color(29, 24, 100, 57),
            color(18, 15, 100, 47),
        ],
        core: ["#ff952d", "#ffb545", "#ffd173"],
        highlight: ["#ffca65", "#ffe7a4"],
        spark: "#ff9950",
        glow: "#ff4c14",
    };
}
