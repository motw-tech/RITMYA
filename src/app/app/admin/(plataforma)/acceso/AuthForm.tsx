"use client";
import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { OAUTH_PROVIDERS, type AuthContent, type OAuthProvider } from "@/lib/auth-providers";
import { ProviderIcon } from "@/app/(auth)/ProviderIcon";
import { deleteMediaFile } from "@/app/app/admin/web/_shared/media-actions";
import { saveAuth } from "./actions";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
function mediaPath(name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `brand/${stamp}-${rand}-${slug(name)}`;
}
const pathFromUrl = (url?: string) => {
  if (!url) return undefined;
  const m = url.match(/\/object\/public\/media\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

export function AuthForm({ initial, version: initialVersion, callbackUrl, enabled }: { initial: AuthContent; version: string | null; callbackUrl: string; enabled: OAuthProvider[] | null }) {
  const [c, setC] = useState<AuthContent>(initial);
  const [version, setVersion] = useState(initialVersion);
  // Lo publicado: los logos que usa ahora la web. Sus archivos solo se borran después de guardar.
  const [saved, setSaved] = useState<AuthContent>(initial);
  const [toDelete, setToDelete] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(c) !== JSON.stringify(saved);
  const patch = (p: Partial<AuthContent>) => setC((x) => ({ ...x, ...p }));
  const f = (k: keyof AuthContent) => ({ id: `auth-${k}`, value: String(c[k] ?? ""), onChange: (e: React.ChangeEvent<HTMLInputElement>) => patch({ [k]: e.target.value }) });

  // Aviso al salir con cambios sin guardar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  /** Quita un logo: si es el publicado, su archivo se borra al guardar; si era una subida sin guardar, ya. */
  const dropIcon = async (url?: string) => {
    const path = pathFromUrl(url);
    if (!path) return;
    const published = Object.values(saved.icons ?? {}).includes(url as string);
    if (published) setToDelete((xs) => (xs.includes(path) ? xs : [...xs, path]));
    else await deleteMediaFile(path);
  };

  const save = () =>
    start(async () => {
      const r = await saveAuth({ ...c, icons: c.icons ?? {} }, version);
      if (!r.ok) return setMsg({ ok: false, text: r.error ?? "Error" });
      if (r.version !== undefined) setVersion(r.version);
      for (const path of toDelete) await deleteMediaFile(path);
      setToDelete([]);
      setSaved(c);
      setMsg({ ok: true, text: "Guardado." });
    });
  const toggle = (id: OAuthProvider) => patch({ providers: c.providers.includes(id) ? c.providers.filter((x) => x !== id) : [...c.providers, id] });
  const move = (id: OAuthProvider, d: -1 | 1) => {
    const i = c.providers.indexOf(id);
    const j = i + d;
    if (i < 0 || j < 0 || j >= c.providers.length) return;
    const p = [...c.providers];
    [p[i], p[j]] = [p[j], p[i]];
    patch({ providers: p });
  };

  const uploadIcon = async (id: OAuthProvider, file: File) => {
    // Sin SVG: el bucket media no lo admite (un SVG con <script> se ejecutaría en el dominio de Storage).
    if (!/^image\/(png|webp|jpeg)$/.test(file.type)) return setMsg({ ok: false, text: "Sube un png, webp o jpg." });
    if (file.size > 1024 * 1024) return setMsg({ ok: false, text: "Máximo 1 MB." });
    const supabase = createClient();
    const path = mediaPath(`${id}-${file.name}`);
    setBusy(id);
    const { error } = await supabase.storage.from("media").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "31536000" });
    setBusy(null);
    if (error) return setMsg({ ok: false, text: `No se pudo subir: ${error.message}` });
    await dropIcon(c.icons?.[id]);
    patch({ icons: { ...c.icons, [id]: supabase.storage.from("media").getPublicUrl(path).data.publicUrl } });
  };
  const resetIcon = async (id: OAuthProvider) => {
    await dropIcon(c.icons?.[id]);
    const icons = { ...c.icons };
    delete icons[id];
    patch({ icons });
  };

  return (
    <div className="space-y-6">
      <div className="card">
        <p className="font-semibold">Textos de la pantalla de acceso</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div><label className="label" htmlFor="auth-headline">Titular, primera línea</label><input className="input" {...f("headline")} /></div>
          <div><label className="label" htmlFor="auth-highlight">Titular, segunda línea (en color)</label><input className="input" {...f("highlight")} /></div>
          <div><label className="label" htmlFor="auth-cta_label">Botón grande</label><input className="input" {...f("cta_label")} /></div>
          <div><label className="label" htmlFor="auth-age_note">Nota de edad (pie)</label><input className="input" {...f("age_note")} /></div>
          <div><label className="label" htmlFor="auth-login_title">Tarjeta de entrar: título</label><input className="input" {...f("login_title")} /></div>
          <div><label className="label" htmlFor="auth-login_subtitle">Tarjeta de entrar: subtítulo</label><input className="input" {...f("login_subtitle")} /></div>
          <div><label className="label" htmlFor="auth-signup_title">Tarjeta de registro: título</label><input className="input" {...f("signup_title")} /></div>
          <div><label className="label" htmlFor="auth-signup_subtitle">Tarjeta de registro: subtítulo</label><input className="input" {...f("signup_subtitle")} /></div>
        </div>
        <p className="help mt-3">Los textos se guardan con el botón «Guardar cambios» de abajo.</p>
      </div>

      <div className="card">
        <p className="font-semibold">Botones “Continuar con…”</p>
        <p className="help mb-4">Marca los que quieras mostrar y ordénalos. Un proveedor marcado aquí solo aparece en la web cuando además está activado en Supabase (pasos abajo); si no, el botón se oculta solo para que nadie vea un error. El logo por defecto es el oficial de cada marca; puedes subir el tuyo (png, webp o jpg).</p>
        <div className="space-y-3">
          {OAUTH_PROVIDERS.map((p) => {
            const on = c.providers.includes(p.id);
            const idx = c.providers.indexOf(p.id);
            return (
              <div key={p.id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 transition ${on ? "border-brand bg-brand-soft/40" : "border-border"}`}>
                <input type="checkbox" checked={on} onChange={() => toggle(p.id)} aria-label={p.label} />
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#141416]">
                  <ProviderIcon provider={p.id} src={c.icons?.[p.id]} size={20} />
                </span>
                <span className="min-w-40 flex-1">
                  <span className="flex items-center gap-2 font-medium">
                    {p.label}
                    {enabled && (
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${enabled.includes(p.id) ? "bg-ok/10 text-ok" : "bg-danger/10 text-danger"}`}>
                        {enabled.includes(p.id) ? "Activo en Supabase" : "No activado en Supabase"}
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-muted">{p.note}</span>
                </span>
                {on && (
                  <span className="flex items-center gap-1">
                    <button type="button" className="btn-ghost px-2 text-xs" onClick={() => move(p.id, -1)} disabled={idx === 0}>↑</button>
                    <button type="button" className="btn-ghost px-2 text-xs" onClick={() => move(p.id, 1)} disabled={idx === c.providers.length - 1}>↓</button>
                  </span>
                )}
                <label className="btn-ghost cursor-pointer text-xs">
                  {busy === p.id ? "Subiendo…" : "Subir logo"}
                  <input type="file" accept="image/png,image/webp,image/jpeg" className="hidden" onChange={(e) => e.target.files?.[0] && uploadIcon(p.id, e.target.files[0])} />
                </label>
                {c.icons?.[p.id] && <button type="button" className="btn-ghost text-xs text-danger" onClick={() => resetIcon(p.id)}>Logo por defecto</button>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3 shadow-lg">
        <button type="button" className="btn-primary" disabled={pending || busy !== null || !dirty} onClick={save}>
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
        <p className="text-sm text-muted">{dirty ? "Tienes cambios sin guardar en los textos o en los botones." : "Todo guardado."}</p>
        {msg && (
          <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>
            {msg.text}
          </p>
        )}
      </div>

      <div className="card space-y-3 text-sm">
        <p className="font-semibold">Cómo activar un proveedor en Supabase (una sola vez por proveedor)</p>
        <ol className="list-decimal space-y-2 pl-5 text-muted">
          <li>
            Panel de Supabase del proyecto → <strong>Authentication → Sign In / Providers</strong> → abre el proveedor.
          </li>
          <li>
            <strong>Google:</strong> Google Cloud Console → APIs y servicios → Credenciales → “ID de cliente OAuth” (aplicación web). URI de redirección autorizada: la que muestra Supabase (termina en <code className="rounded bg-foreground/5 px-1">/auth/v1/callback</code>).
          </li>
          <li>
            <strong>Discord:</strong> discord.com/developers → New Application → OAuth2 → copia Client ID y Client Secret, y en “Redirects” añade la misma URL de Supabase.
          </li>
          <li>Pega Client ID y Client Secret en Supabase y activa el proveedor.</li>
          <li>
            Supabase → <strong>Authentication → URL Configuration</strong>: Site URL = la web, y en “Redirect URLs”:
            <code className="ml-1 rounded bg-foreground/5 px-1">{callbackUrl}</code>
          </li>
        </ol>
        <p className="text-muted">
          <strong>TikTok e Instagram:</strong> Supabase no los ofrece como proveedores de acceso. Instagram solo se vincula a través de Facebook (Meta) y TikTok exige una app aprobada con “Login Kit”. Mientras tanto, los creadores conectan su TikTok o Instagram en el onboarding para medir sus views.
        </p>
      </div>
    </div>
  );
}
