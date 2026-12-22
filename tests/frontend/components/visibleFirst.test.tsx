// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VisibleFirst from "../../../apps/web/components/Device/VisibleFirst";

const ROW = 100;
const items = Array.from({ length: 60 }, (_, index) => ({
    key: `k${index}`,
    content: <p>{`card ${index}`}</p>,
    space: index === 50 ? null : <span />,
}));

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
        function (this: HTMLElement) {
            const top = [...(this.parentElement?.children ?? [])].indexOf(this);
            return { top: top * ROW, bottom: (top + 1) * ROW } as DOMRect;
        }
    );
});
afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

it("draws the items on screen first and the others after the paint, in order", () => {
    const { container } = render(<VisibleFirst items={items} />);
    const list = container.firstElementChild!;
    const drawn = Math.ceil((window.innerHeight + 100) / ROW);
    expect(list.children).toHaveLength(60);
    // The screen, its margin, and the one item whose size is unknown.
    expect(list.querySelectorAll("p")).toHaveLength(drawn + 1);
    expect(list.children[0].textContent).toBe("card 0");
    expect(list.querySelectorAll("[data-space]")).toHaveLength(59 - drawn);

    act(() => vi.advanceTimersByTime(3000));
    expect(list.querySelectorAll("[data-space]")).toHaveLength(0);
    expect([...list.children].map((node) => node.textContent)).toEqual(
        items.map((_, index) => `card ${index}`)
    );
});

it("draws a short list whole", () => {
    const { container } = render(<VisibleFirst items={items.slice(0, 5)} />);
    expect(container.querySelectorAll("p")).toHaveLength(5);
    expect(container.querySelectorAll("[data-space]")).toHaveLength(0);
});
