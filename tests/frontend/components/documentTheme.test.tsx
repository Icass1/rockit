// @vitest-environment jsdom
import { getTheme } from "@rockit/theme";
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useDocumentTheme } from "../../../apps/mobile/platform/useDocumentTheme.web";

afterEach(cleanup);
it("uses the page background for WebKit chrome and the footer color at the bottom inset", () => {
    const root = document.createElement("div");
    root.id = "root";
    document.body.appendChild(root);
    const dark = getTheme("dark"),
        light = getTheme("light");
    const view = renderHook(
        ({ mode, background, bottom }) =>
            useDocumentTheme(mode, background, bottom),
        {
            initialProps: {
                mode: "dark" as "dark" | "light",
                background: dark.background,
                bottom: dark.secondary,
            },
        }
    );
    const rgb = (color: string) => {
        const element = document.createElement("div");
        element.style.color = color;
        return element.style.color;
    };
    expect(document.body.style.backgroundColor).toBe(rgb(dark.background));
    expect(document.documentElement.style.backgroundColor).toBe(
        rgb(dark.background)
    );
    expect(root.style.backgroundColor).toBe(rgb(dark.background));
    expect(
        document
            .querySelector('meta[name="theme-color"]')
            ?.getAttribute("content")
    ).toBe(dark.background);
    expect(document.body.style.backgroundImage).toContain(
        `${dark.secondary} calc(100% - env(safe-area-inset-bottom, 0px))`
    );
    view.rerender({
        mode: "light",
        background: light.background,
        bottom: light.secondary,
    });
    expect(document.body.style.backgroundColor).toBe(rgb(light.background));
    expect(
        document
            .querySelector('meta[name="theme-color"]')
            ?.getAttribute("content")
    ).toBe(light.background);
    expect(document.body.style.backgroundImage).toContain(
        `${light.secondary} calc(100% - env(safe-area-inset-bottom, 0px))`
    );
    expect(root.style.backgroundColor).toBe(rgb(light.background));
    expect(document.documentElement.style.colorScheme).toBe("light");
    view.rerender({
        mode: "dark",
        background: dark.background,
        bottom: dark.background,
    });
    expect(document.body.style.backgroundColor).toBe(rgb(dark.background));
    root.remove();
});
