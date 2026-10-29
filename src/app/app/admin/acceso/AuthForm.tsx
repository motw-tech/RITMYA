"use client";
import { useState, useTransition } from "react";
import { OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
import { saveAuth } from "./actions";

export function AuthForm({ initial, callbackUrl }: { initial: AuthContent; callbackUrl: string }) {
  const [sel, setSel] = useState<OAuthProvider[]>(initial.providers);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const toggle = (id: OAuthProvider) => setSel((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  return (
    <div className="space-y-6">
      <div className="card">
        <p className="font-semibold">Botones de “Registrarme con…” en la web</p>
        <p className="help mb-4">Marca los que quieras mostrar. Un proveedor marcado aquí solo funcionará si también está activado en Supabase (pasos abajo).</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {OAUTH_PROVIDERS.map((p) => (
            <label key={p.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${sel.includes(p.id) ? "border-brand bg-brand-soft/40" : "border-border"}`}>
              <input type="checkbox" className="mt-1" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
              <span>
                <span className="block font-medium">{p.label}</span>
                <span className="block text-xs text-muted">{p.note}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="btn-primary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await saveAuth({ providers: sel });
                setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
              })
            }
          >
            {pending ? "Guardando…" : "Guardar"}
          </button>
          {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
        </div>
      </div>

      <div className="card space-y-3 text-sm">
        <p className="font-semibold">Cómo activar un proveedor en Supabase (una sola vez por proveedor)</p>
        <ol className="list-decimal space-y-2 pl-5 text-muted">
          <li>
            Entra en el panel de Supabase del proyecto → <strong>Authentication → Sign In / Providers</strong> y abre el proveedor (p. ej. Google).
          </li>
          <li>
            Crea las credenciales en el proveedor. Para Google: Google Cloud Console → APIs y servicios → Credenciales → <strong>ID de cliente OAuth</strong> (tipo “Aplicación web”). Como URI de redirección autorizada pon exactamente la que muestra Supabase (termina en <code className="rounded bg-foreground/5 px-1">/auth/v1/callback</code>).
          </li>
          <li>Copia el Client ID y el Client Secret en Supabase y activa el proveedor.</li>
          <li>
            En Supabase → <strong>Authentication → URL Configuration</strong>, comprueba que la Site URL es la web y que en “Redirect URLs” está:
            <code className="ml-1 rounded bg-foreground/5 px-1">{callbackUrl}</code>
          </li>
          <li>Marca el proveedor aquí arriba y guarda. Prueba el botón en /registro.</li>
        </ol>
        <p className="text-muted">
          <strong>TikTok e Instagram:</strong> Supabase no los ofrece como proveedores de acceso. Instagram solo se puede vincular a través de Facebook (Meta) y TikTok exige una app aprobada por TikTok con “Login Kit”; se puede hacer más adelante con un flujo propio, pero no en dos clics. Mientras tanto, los creadores ya conectan su cuenta de TikTok o Instagram en el onboarding para medir sus views.
        </p>
      </div>
    </div>
  );
}
