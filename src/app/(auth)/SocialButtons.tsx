"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROVIDER_LABEL, providerIcon, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
import { safeNext } from "@/lib/safe-next";
import { APP_CALLBACK_PATH, appBuild, appPlatform, providersForClient, usesAuthSession } from "@/lib/app-client";
import { ProviderIcon } from "./ProviderIcon";
import { LegalLink } from "@/components/LegalLink";

/**
 * Botones "Continuar con …". Las cuentas nuevas se crean siempre como creador (lo hace el trigger); aquí solo viajan
 * el destino (`next`, validado) y el código de referido. Los proveedores activos y sus logos se eligen en
 * Admin → Registro y acceso; cada uno debe estar habilitado también en Supabase.
 */
const noSubscribe = () => () => {};

export function SocialButtons({ auth, next = "/app", refCode, legalNote = false, dividerLabel = "o" }: { auth: AuthContent; next?: string; refCode?: string; legalNote?: boolean; /** Texto de la raya de debajo («o»; en la web, «o con tu email»). */ dividerLabel?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // En la app de iOS (Capacitor, user agent «RitmyaApp/<build>») solo algunas redes (ver app-client.ts): la build 1
  // ninguna, la 2 solo Apple y desde la 3 también Google y Discord (en ASWebAuthenticationSession). En el servidor es
  // el navegador (null) y en el cliente se lee al hidratar (sin desajustes).
  const build = useSyncExternalStore(noSubscribe, () => appBuild(navigator.userAgent), () => null);
  const platform = useSyncExternalStore(noSubscribe, () => appPlatform(navigator.userAgent), () => null);
  const providers = providersForClient(build, auth.providers, platform);
  // Si se cierra la hoja de Google/Discord sin entrar, la app avisa con este evento para volver a habilitar los botones.
  useEffect(() => {
    const reset = () => setBusy(null);
    window.addEventListener("ritmya:auth-cancel", reset);
    return () => window.removeEventListener("ritmya:auth-cancel", reset);
  }, []);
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
      options: {
        redirectTo: `${window.location.origin}${usesAuthSession(build, provider, platform) ? APP_CALLBACK_PATH : "/auth/callback"}?${params.toString()}`,
        // Google deja elegir la cuenta (si no, tras cerrar sesión vuelve a entrar solo con la última).
        ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
      },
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
          <button key={p} type="button" onClick={() => go(p)} disabled={busy !== null} className="vz-auth-btn" data-provider={p}>
            <ProviderIcon provider={p} src={providerIcon(auth, p)} />
            {busy === p ? "Conectando…" : `Continuar con ${PROVIDER_LABEL[p]}`}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="au-err text-sm text-[#ff9a86]">
          {error}
        </p>
      )}
      {legalNote && (
        <p className="au-muted text-center text-[11px] leading-snug text-white/65">
          Si aún no tienes cuenta, al continuar con una red social creas una y aceptas los{" "}
          <LegalLink section="terminos" className="au-muted underline hover:text-white">
            términos
          </LegalLink>{" "}
          y la{" "}
          <LegalLink section="privacidad" className="au-muted underline hover:text-white">
            política de privacidad
          </LegalLink>
          , y confirmas que tienes 18 años o más.
        </p>
      )}
      <div className="au-muted flex items-center gap-3 text-xs text-white/65" aria-hidden>
        <span className="au-divider h-px flex-1 bg-white/15" />
        {dividerLabel}
        <span className="au-divider h-px flex-1 bg-white/15" />
      </div>
    </div>
  );
}
