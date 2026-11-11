"use client";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROVIDER_LABEL, providerIcon, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
import { safeNext } from "@/lib/safe-next";
import { ProviderIcon } from "./ProviderIcon";

/**
 * Botones "Continuar con …". Las cuentas nuevas se crean siempre como creador (lo hace el trigger); aquí solo viajan
 * el destino (`next`, validado) y el código de referido. Los proveedores activos y sus logos se eligen en
 * Admin → Registro y acceso; cada uno debe estar habilitado también en Supabase.
 */
const noSubscribe = () => () => {};

/** "web" en el navegador; "app" en la app de iOS desde la build 2; "app-v1" en la build 1 (sin Apple). */
function appClient(ua: string): "web" | "app" | "app-v1" {
  if (!/RitmyaApp/.test(ua)) return "web";
  const build = Number(/RitmyaApp\/(\d+)/.exec(ua)?.[1] ?? 1);
  return build >= 2 ? "app" : "app-v1";
}

export function SocialButtons({ auth, next = "/app", refCode, legalNote = false }: { auth: AuthContent; next?: string; refCode?: string; legalNote?: boolean }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // En la app de iOS (Capacitor, user agent «RitmyaApp») solo Apple: Google, Facebook y el resto bloquean el inicio
  // de sesión dentro de una app. La build 1 de la app («RitmyaApp» sin versión) corta el inicio de sesión con Apple en
  // iPhones reales (lo toma como «Sin conexión»): ahí no se ofrece y se entra con el email. Desde la build 2
  // («RitmyaApp/2») vuelve a salir. En el servidor es "web" y en el navegador se lee al hidratar (sin desajustes).
  const client = useSyncExternalStore(noSubscribe, () => appClient(navigator.userAgent), () => "web" as const);
  const providers = client === "web" ? auth.providers : client === "app" ? auth.providers.filter((p) => p === "apple") : [];
  if (providers.length === 0) return null;

  const go = async (provider: OAuthProvider) => {
    setBusy(provider);
    setError(null);
    const supabase = createClient();
    const params = new URLSearchParams({ next: safeNext(next) });
    if (refCode) params.set("ref", refCode);
    // Con Apple, el callback guarda sus tokens para poder revocarlos si se borra la cuenta (App Store 5.1.1(v)).
    if (provider === "apple") params.set("p", "apple");
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: `${window.location.origin}/auth/callback?${params.toString()}` },
    });
    if (error) {
      setBusy(null);
      setError(`No se pudo conectar con ${PROVIDER_LABEL[provider]}. Inténtalo de nuevo o usa el email.`);
    }
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-2">
        {providers.map((p) => (
          <button key={p} type="button" onClick={() => go(p)} disabled={busy !== null} className="vz-auth-btn">
            <ProviderIcon provider={p} src={providerIcon(auth, p)} />
            {busy === p ? "Conectando…" : `Continuar con ${PROVIDER_LABEL[p]}`}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-[#ff9a86]">
          {error}
        </p>
      )}
      {legalNote && (
        <p className="text-center text-[11px] leading-snug text-white/65">
          Si aún no tienes cuenta, al continuar con una red social creas una y aceptas los{" "}
          <Link href="/legal#terminos" className="underline hover:text-white" target="_blank">
            términos
          </Link>{" "}
          y la{" "}
          <Link href="/legal#privacidad" className="underline hover:text-white" target="_blank">
            política de privacidad
          </Link>
          , y confirmas que tienes 18 años o más.
        </p>
      )}
      <div className="flex items-center gap-3 text-xs text-white/65" aria-hidden>
        <span className="h-px flex-1 bg-white/15" />
        o
        <span className="h-px flex-1 bg-white/15" />
      </div>
    </div>
  );
}
