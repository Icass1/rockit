"use client";

import { useState, type FormEvent, type JSX } from "react";
import { useRouter } from "next/navigation";
import { LabHttp } from "@/runtime/labHttp";
import { rememberUser } from "@/runtime/syncRuntime";
import { TextInput } from "@/components/TextInput";

export function LoginClient(): JSX.Element {
    const router = useRouter();
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
        event.preventDefault();
        setBusy(true);
        setError(null);
        const response = await LabHttp.login({
            username,
            password,
            platform: "WEB",
            rememberMe: true,
        });
        setBusy(false);
        if (!response.isOk() || !response.result) {
            setError("Wrong username or password.");
            return;
        }
        rememberUser({ publicId: response.result.userId, username });
        router.push("/");
    }

    return (
        <main className="flex min-h-dvh items-center justify-center p-6">
            <form
                onSubmit={submit}
                className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-neutral-800 bg-neutral-900/60 p-6"
            >
                <h1 className="text-xl font-semibold">Rockit sync lab</h1>
                <label htmlFor="username" className="text-sm text-neutral-400">
                    Username
                </label>
                <TextInput
                    id="username"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                />
                <label htmlFor="password" className="text-sm text-neutral-400">
                    Password
                </label>
                <TextInput
                    id="password"
                    secret
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                />
                {error && (
                    <p role="alert" className="text-sm text-red-400">
                        {error}
                    </p>
                )}
                <button
                    type="submit"
                    disabled={busy}
                    className="rounded-md bg-pink-600 px-4 py-2 font-medium hover:bg-pink-500 focus-visible:ring-2 focus-visible:ring-pink-300 focus-visible:outline-none disabled:opacity-50"
                >
                    {busy ? "Signing in…" : "Sign in"}
                </button>
            </form>
        </main>
    );
}
