"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { PROVIDER_LABEL, providerIcon, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";

/**
 * Botones "Continuar con …". El rol elegido viaja en la URL de vuelta para asignarlo a las cuentas nuevas.
 * Los proveedores activos y sus logos se eligen en Admin → Registro y acceso; cada uno debe estar habilitado también en Supabase.
 */
export function SocialButtons({ auth, role, next = "/app", refCode }: { auth: AuthContent; role?: "creator" | "artist"; next?: string; refCode?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (auth.providers.length === 0) return null;

  const go = async (provider: OAuthProvider) => {
    setBusy(provider);
    setError(null);
    const supabase = createClient();
    const params = new URLSearchParams({ next });
    if (role) params.set("rol", role);
    if (refCode) params.set("ref", refCode);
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
        {auth.providers.map((p) => (
          <button key={p} type="button" onClick={() => go(p)} disabled={busy !== null} className="vz-auth-btn">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={providerIcon(auth, p)} alt="" width={18} height={18} className="h-[18px] w-[18px] object-contain" onError={(e) => (e.currentTarget.style.display = "none")} />
            {busy === p ? "Conectando…" : `Continuar con ${PROVIDER_LABEL[p]}`}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-[#ff8a73]">{error}</p>}
      <div className="flex items-center gap-3 text-xs text-white/40">
        <span className="h-px flex-1 bg-white/15" />
        o
        <span className="h-px flex-1 bg-white/15" />
      </div>
    </div>
  );
}
