type Listener = () => void;

/** Longest a stuck or hidden page may hold back what waits for its paint. */
const PAINT_TIMEOUT_MS = 2000;

let painted = false;
let waiting: Listener[] | null = null;

function release(): void {
    if (painted) return;
    painted = true;
    const ready = waiting ?? [];
    waiting = null;
    for (const listener of ready) listener();
}

/**
 * The browser reports the first paint once it is on screen. A frame callback
 * would run while the covers of that frame are still being decoded.
 */
function watch(): void {
    setTimeout(release, PAINT_TIMEOUT_MS);
    try {
        const observer = new PerformanceObserver((list) => {
            if (list.getEntriesByName("first-contentful-paint").length === 0)
                return;
            observer.disconnect();
            release();
        });
        observer.observe({ type: "paint", buffered: true });
    } catch {
        requestAnimationFrame(() => setTimeout(release));
    }
}

/**
 * Run ``listener`` after the app shell's first screen is on display, or now if
 * it already is. For work that screen does not show. Returns a function that
 * cancels it.
 */
export function afterFirstPaint(listener: Listener): () => void {
    if (painted) {
        listener();
        return () => undefined;
    }
    if (!waiting) {
        waiting = [];
        watch();
    }
    waiting.push(listener);
    return () => {
        waiting = waiting?.filter((item) => item !== listener) ?? null;
    };
}
