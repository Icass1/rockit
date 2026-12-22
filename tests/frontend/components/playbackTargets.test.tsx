// @vitest-environment jsdom
import { createPlaybackTargets } from "@rockit/ui/headless/usePlaybackTarget";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

afterEach(cleanup);

function source<T>(initial: T) {
    let value = initial;
    const callbacks = new Set<() => void>();
    return {
        get: () => value,
        set(next: T) {
            value = next;
            callbacks.forEach((cb) => cb());
        },
        listen(fn: () => void) {
            callbacks.add(fn);
            return () => callbacks.delete(fn);
        },
        callbacks,
    };
}

it("shares subscriptions, updates only the affected surfaces and releases the last listener", () => {
    const currentMediaAtom = source({ publicId: "song" });
    const currentListAtom = source("mix");
    const playingAtom = source(false);
    const playCollection = vi.fn(async () => {});
    const togglePlayPauseOrSetMedia = vi.fn();
    const controls = createPlaybackTargets({
        queueManager: { currentMediaAtom, currentListAtom, playCollection },
        mediaPlayerManager: { playingAtom, togglePlayPauseOrSetMedia },
    });
    const renders = vi.fn();
    function Target({ id, list = false }: { id: string; list?: boolean }) {
        const active = controls.usePlaying(id, list);
        renders(id, active);
        return null;
    }
    const view = render(
        <>
            <Target id="song" />
            <Target id="song" />
            <Target id="mix" list />
            {Array.from({ length: 100 }, (_, i) => (
                <Target id={String(i)} key={i} />
            ))}
        </>
    );
    for (const signal of [currentListAtom, currentMediaAtom, playingAtom])
        expect(signal.callbacks.size).toBe(1);
    renders.mockClear();
    act(() => playingAtom.set(true));
    expect(renders).toHaveBeenCalledTimes(3);
    expect(renders).toHaveBeenCalledWith("mix", true);
    renders.mockClear();
    act(() => currentMediaAtom.set({ publicId: "42" }));
    expect(renders).toHaveBeenCalledTimes(3);
    expect(renders).toHaveBeenCalledWith("song", false);
    expect(renders).toHaveBeenCalledWith("42", true);
    expect(controls.toggleCurrent("song")).toBe(false);
    expect(controls.toggleCurrent("42")).toBe(true);
    controls.playCollection("mix");
    expect(togglePlayPauseOrSetMedia).toHaveBeenCalledTimes(2);
    expect(playCollection).not.toHaveBeenCalled();
    controls.playCollection("liked");
    expect(playCollection).toHaveBeenCalledWith("liked");
    view.unmount();
    for (const signal of [currentListAtom, currentMediaAtom, playingAtom])
        expect(signal.callbacks.size).toBe(0);
});
