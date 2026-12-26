"use client";

import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { APP_NAME, Wortmarke } from "@/components/layout/wortmarke";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { zielNachAnmeldung } from "@/lib/sprungziele";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError("");

    const formData = new FormData(e.currentTarget);
    const result = await signIn("credentials", {
      email: formData.get("email"),
      password: formData.get("password"),
      redirect: false,
    });

    if (result?.error) {
      setError(result.code === "ausgelastet" ? "Der Server ist gerade ausgelastet. Bitte in einer Minute erneut versuchen." : "Ungültige Anmeldedaten");
      setLoading(false);
    } else {
      router.push(zielNachAnmeldung(window.location.search, window.location.hash));
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Markenseite: einfarbig wie die Navigation. */}
      <aside className="app-schiene app-auf-marke hidden flex-col justify-between p-10 lg:flex">
        <Wortmarke className="text-white" />
        <p className="max-w-[22ch] text-[30px] leading-[1.15] font-[550] tracking-[-0.04em] text-white">
          Dienste planen, Zeiten erfassen, Team informieren.
        </p>
        <p className="text-[12px] text-[color:var(--schiene-gedimmt)]">
          Interner Zugang
        </p>
      </aside>

      <main className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-[22rem]">
          <Wortmarke className="mb-8 lg:hidden" />

          <p className="app-label">{APP_NAME}</p>
          <h1 className="mt-1 mb-6 text-[28px] leading-none font-[560] tracking-[-0.03em]">
            Anmelden
          </h1>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">E-Mail</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Passwort</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
            {error && (
              <p
                role="alert"
                className="rounded-[var(--radius)] bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
              >
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Wird angemeldet ..." : "Anmelden"}
            </Button>
          </form>

          <p className="mt-6 border-t pt-4 text-[13px] leading-relaxed text-muted-foreground">
            Einen Einladungslink erhältst du von
            deiner Administration.
          </p>
        </div>
      </main>
    </div>
  );
}
