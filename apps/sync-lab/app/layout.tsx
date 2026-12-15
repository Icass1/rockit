import type { JSX, ReactNode } from "react";
import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
    title: "Rockit sync lab",
    description: "Local-first sync engine test client",
};

export default function RootLayout({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    return (
        <html lang="en">
            <body>{children}</body>
        </html>
    );
}
