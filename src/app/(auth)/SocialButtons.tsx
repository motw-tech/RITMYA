"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { OAuthProvider } from "@/lib/auth-providers";

const LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  facebook: "Facebook",
  discord: "Discord",
  twitch: "Twitch",
  spotify: "Spotify",
  twitter: "X",
};

/**
 * Botones "Continuar con …". El rol elegido viaja en la URL de vuelta para asignarlo a las cuentas nuevas.
 * Los proveedores activos se eligen en Admin → Registro y acceso; cada uno debe estar habilitado también en Supabase.
 */
export function SocialButtons({ providers, role, next = "/app", intent }: { providers: OAuthProvider[]; role?: "creator" | "artist"; next?: string; intent: "signup" | "login" }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (providers.length === 0) return null;

  const go = async (provider: OAuthProvider) => {
    setBusy(provider);
    setError(null);
    const supabase = createClient();
    const params = new URLSearchParams({ next });
    if (role) params.set("rol", role);
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?${params.toString()}` },
    });
    if (error) {
      setBusy(null);
      setError(`No se pudo conectar con ${LABELS[provider]}. Inténtalo de nuevo o usa el email.`);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2">
        {providers.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => go(p)}
            disabled={busy !== null}
            className="flex w-full items-center justify-center gap-2 rounded-full border border-border bg-surface px-4 py-2.5 text-sm font-semibold transition hover:bg-foreground/5 disabled:opacity-60"
          >
            {busy === p ? "Conectando…" : `${intent === "signup" ? "Registrarme" : "Entrar"} con ${LABELS[p]}`}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <div className="flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-border" />
        o con tu email
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
