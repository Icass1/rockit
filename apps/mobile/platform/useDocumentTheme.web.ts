import { useEffect } from "react";
import type { ThemeMode } from "@rockit/theme";

/** WebKit paints outside the CSS viewport from the document, not the tab bar. */
export function useDocumentTheme(
    mode: ThemeMode,
    background: string,
    bottomBackground: string
): void {
    useEffect(() => {
        if (!document.getElementById("rockit-touch-selection")) {
            const style = document.createElement("style");
            style.id = "rockit-touch-selection";
            style.textContent = `body *:not(input):not(textarea):not([contenteditable="true"]) { -webkit-user-select:none !important; user-select:none !important; -webkit-touch-callout:none; } input,textarea,[contenteditable="true"],[contenteditable="true"] * { -webkit-user-select:text !important; user-select:text !important; -webkit-touch-callout:default; } img { -webkit-user-drag:none; }`;
            document.head.appendChild(style);
        }
        document.documentElement.style.backgroundColor = background;
        document.documentElement.style.colorScheme = mode;
        document.body.style.backgroundColor = background;
        const bottomStart = "calc(100% - env(safe-area-inset-bottom, 0px))";
        document.body.style.backgroundImage = `linear-gradient(to bottom, ${background} ${bottomStart}, ${bottomBackground} ${bottomStart})`;
        const root = document.getElementById("root");
        if (root) root.style.backgroundColor = background;
        let meta = document.querySelector<HTMLMetaElement>(
            'meta[name="theme-color"]'
        );
        if (!meta) {
            meta = document.createElement("meta");
            meta.name = "theme-color";
            document.head.appendChild(meta);
        }
        meta.content = background;
    }, [mode, background, bottomBackground]);
}
