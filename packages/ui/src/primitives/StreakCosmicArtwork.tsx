import type {
    streakCosmicKind,
    streakCosmicPalette,
} from "@rockit/ui/headless/streakArtwork";
import {
    Circle,
    Defs,
    Ellipse,
    G,
    LinearGradient,
    Path,
    RadialGradient,
    Stop,
} from "@rockit/ui/streakSvg";

type ArtworkProps = {
    elapsed: number;
    id: string;
    palette: ReturnType<typeof streakCosmicPalette>;
};

export function StreakCosmicArtwork({
    kind,
    ...props
}: ArtworkProps & { kind: NonNullable<ReturnType<typeof streakCosmicKind>> }) {
    switch (kind) {
        case "comet":
            return <Comet {...props} />;
        case "orbit":
            return <Orbit {...props} />;
        case "galaxy":
            return <Galaxy {...props} />;
    }
}

const turn = Math.PI * 2;

function Comet({ elapsed, id, palette }: ArtworkProps) {
    const pulse = (Math.sin((elapsed / 1800) * turn) + 1) / 2;
    const flutter = Math.sin((elapsed / 1450) * turn) * 4;
    return (
        <G>
            <Defs>
                <LinearGradient
                    id={`${id}-tail`}
                    x1="0%"
                    y1="100%"
                    x2="95%"
                    y2="0%"
                >
                    <Stop offset="0" stopColor={palette.shade} />
                    <Stop offset="0.57" stopColor={palette.color} />
                    <Stop offset="1" stopColor={palette.light} />
                </LinearGradient>
                <RadialGradient id={`${id}-head`} cx="34%" cy="28%" r="77%">
                    <Stop offset="0" stopColor={palette.highlight} />
                    <Stop offset="0.58" stopColor={palette.light} />
                    <Stop offset="1" stopColor={palette.shade} />
                </RadialGradient>
                <RadialGradient id={`${id}-glow`}>
                    <Stop
                        offset="0.4"
                        stopColor={palette.glow}
                        stopOpacity={0.42}
                    />
                    <Stop offset="1" stopColor={palette.glow} stopOpacity={0} />
                </RadialGradient>
            </Defs>
            <Circle
                cx={30}
                cy={71}
                r={29 + pulse * 2}
                fill={`url(#${id}-glow)`}
            />
            <G transform={`rotate(${flutter} 30 71)`}>
                <Path
                    d={`M21 57 C32 47 50 ${39 + flutter} 62 25 L87 10 L73 29 L83 24 C64 49 58 61 43 78 Z`}
                    fill={`url(#${id}-tail)`}
                />
                <Path
                    d={`M25 67 Q46 53 73 ${28 + flutter} Q53 58 38 73 Z`}
                    fill={palette.highlight}
                    opacity={0.33 + pulse * 0.26}
                />
                <Circle
                    cx={84}
                    cy={36 - pulse * 5}
                    r={3.5}
                    fill={palette.light}
                    opacity={0.46 + pulse * 0.5}
                />
                <Circle
                    cx={70 + pulse * 5}
                    cy={48}
                    r={2}
                    fill={palette.light}
                    opacity={0.72 - pulse * 0.44}
                />
            </G>
            <Circle
                cx={30}
                cy={71}
                r={16.5 + pulse}
                fill={`url(#${id}-head)`}
            />
        </G>
    );
}

function Orbit({ elapsed, id, palette }: ArtworkProps) {
    const angle = 0.27 + (elapsed / 5300) * turn;
    const x = 50 + 39 * Math.cos(angle);
    const y = 52 + 16 * Math.sin(angle);
    const front = Math.sin(angle) >= 0;
    const moon = (
        <G>
            <Circle cx={x} cy={y} r={11} fill={`url(#${id}-moon-glow)`} />
            <Circle cx={x} cy={y} r={5} fill={palette.highlight} />
        </G>
    );
    return (
        <G transform="rotate(-27 50 52)">
            <Defs>
                <RadialGradient id={`${id}-planet`} cx="37%" cy="24%" r="79%">
                    <Stop offset="0" stopColor={palette.highlight} />
                    <Stop offset="0.32" stopColor={palette.light} />
                    <Stop offset="0.7" stopColor={palette.color} />
                    <Stop offset="1" stopColor={palette.shade} />
                </RadialGradient>
                <RadialGradient id={`${id}-moon-glow`}>
                    <Stop
                        offset="0.25"
                        stopColor={palette.glow}
                        stopOpacity={0.65}
                    />
                    <Stop offset="1" stopColor={palette.glow} stopOpacity={0} />
                </RadialGradient>
            </Defs>
            <Ellipse
                cx={50}
                cy={52}
                rx={39}
                ry={16}
                fill="none"
                stroke={palette.color}
                strokeWidth={3}
            />
            {!front && moon}
            <Circle cx={50} cy={50} r={23} fill={`url(#${id}-planet)`} />
            <Path
                d="M11 52a39 16 0 0 0 78 0"
                fill="none"
                stroke={palette.light}
                strokeWidth={3}
            />
            {front && moon}
        </G>
    );
}

const stars = [
    { x: 87, y: 35, radius: 2.4 },
    { x: 69, y: 69, radius: 2.6 },
    { x: 33, y: 74, radius: 2 },
    { x: 15, y: 53, radius: 2.8 },
    { x: 26, y: 26, radius: 2 },
    { x: 62, y: 32, radius: 2.1 },
];

function Galaxy({ elapsed, id, palette }: ArtworkProps) {
    const rotation = (elapsed / 12000) * 360;
    const glow = (Math.sin((elapsed / 2600) * turn) + 1) / 2;

    return (
        <G>
            <Defs>
                <RadialGradient id={`${id}-cloud`}>
                    <Stop
                        offset="0.14"
                        stopColor={palette.color}
                        stopOpacity={0.64}
                    />
                    <Stop
                        offset="0.56"
                        stopColor={palette.glow}
                        stopOpacity={0.26}
                    />
                    <Stop
                        offset="1"
                        stopColor={palette.shade}
                        stopOpacity={0}
                    />
                </RadialGradient>
                <LinearGradient
                    id={`${id}-arms`}
                    x1="0%"
                    y1="100%"
                    x2="100%"
                    y2="0%"
                >
                    <Stop offset="0" stopColor={palette.shade} />
                    <Stop offset="0.44" stopColor={palette.color} />
                    <Stop offset="0.53" stopColor={palette.highlight} />
                    <Stop offset="1" stopColor={palette.light} />
                </LinearGradient>
            </Defs>
            <Circle
                cx={50}
                cy={50}
                r={45}
                fill={`url(#${id}-cloud)`}
                opacity={0.8 + glow * 0.2}
            />
            <G transform="rotate(-22 50 50)">
                <G transform="translate(0 14) scale(1 0.72)">
                    <G transform={`rotate(${rotation} 50 50)`}>
                        <Path
                            d="M13 57C6 34 31 16 57 23C78 29 78 50 62 57C54 61 44 58 44 51M87 43C94 66 69 84 43 77C22 71 22 50 38 43C46 39 56 42 56 49"
                            fill="none"
                            stroke={`url(#${id}-arms)`}
                            strokeWidth={7}
                            strokeLinecap="round"
                        />
                        {stars.map(({ x, y, radius }, index) => (
                            <Circle
                                key={x}
                                cx={x}
                                cy={y}
                                r={radius}
                                fill={palette.light}
                                opacity={
                                    0.4 +
                                    (Math.sin(elapsed / 470 + index) + 1) * 0.28
                                }
                            />
                        ))}
                        <Circle
                            cx={50}
                            cy={50}
                            r={9 + glow}
                            fill={palette.light}
                        />
                        <Circle
                            cx={50}
                            cy={50}
                            r={4.5}
                            fill={palette.highlight}
                        />
                    </G>
                </G>
            </G>
        </G>
    );
}
