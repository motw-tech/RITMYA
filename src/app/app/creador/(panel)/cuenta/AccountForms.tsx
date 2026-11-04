"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { signOut } from "@/app/(auth)/actions";
import { COUNTRIES, LANGS, MAX_NICHES, NICHES, knownNiches } from "@/lib/niches";
import { AUDIENCE_COUNTRIES, audienceFactor, creatorPriceBounds, formatEur, suggestedPriceCents, type PricingParams } from "@/lib/pricing";
import { savePrice } from "../../onboarding/actions";
import { changeEmail, deleteMyAccount, resubmitProfile, saveAccountBasics, saveCreatorProfile } from "../actions";
import { PasswordChange } from "@/components/app/PasswordChange";

type Msg = { ok: boolean; text: string } | null;
const MsgLine = ({ msg }: { msg: Msg }) => (msg ? <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p> : null);

export function BasicsForm({ userId, initial }: { userId: string; initial: { display_name: string; country: string; avatar_url: string | null } }) {
  const router = useRouter();
  const [name, setName] = useState(initial.display_name);
  const [country, setCountry] = useState(initial.country);
  const [avatar, setAvatar] = useState<string | null>(initial.avatar_url);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, progress, error } = useUpload("media");
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAccountBasics({ display_name: name, country, avatar_url: avatar });
          setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) router.refresh();
        });
      }}
    >
      <div className="flex items-center gap-4">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand/20 text-lg font-bold text-brand">{initials || "V"}</span>
        )}
        <div className="space-y-1">
          <label className="btn-secondary cursor-pointer text-xs">
            <Icon name="upload" size={14} /> {progress === "uploading" ? "Subiendo…" : "Cambiar foto"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const up = await upload(f, `avatars/${userId}`, { maxMb: 5, accept: /^image\//, acceptText: "Sube una imagen." });
                if (up?.publicUrl) setAvatar(up.publicUrl);
              }}
            />
          </label>
          {avatar && <button type="button" className="block text-xs text-white/40 hover:text-danger" onClick={() => setAvatar(null)}>Quitar foto</button>}
          {error && <p className="text-xs text-danger">{error}</p>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="display_name">Nombre con el que te ven los artistas</label>
          <input id="display_name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </div>
        <div>
          <label className="label" htmlFor="country">País</label>
          <select id="country" className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        <MsgLine msg={msg} />
      </div>
    </form>
  );
}

export function ProfileForm({ initial, params, views30, suggestedCents, priceCents, reviewStatus }: { initial: { niches: string[]; content_language: string; audience_country: string }; params: PricingParams; views30: number; suggestedCents: number | null; priceCents: number | null; reviewStatus: string }) {
  const router = useRouter();
  const [niches, setNiches] = useState<string[]>(knownNiches(initial.niches));
  const [lang, setLang] = useState(initial.content_language);
  const [audience, setAudience] = useState(initial.audience_country);
  const [price, setPrice] = useState<number>(priceCents ? priceCents / 100 : suggestedCents ? suggestedCents / 100 : 50);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const factor = audienceFactor(audience, params);
  const liveSuggested = views30 > 0 ? suggestedPriceCents(views30, true, params, factor) : suggestedCents;
  const bounds = liveSuggested ? creatorPriceBounds(liveSuggested, params) : null;
  const clamp = (v: number) => (bounds ? Math.min(bounds.maxCents / 100, Math.max(bounds.minCents / 100, v)) : v);

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r1 = await saveCreatorProfile({ niches, content_language: lang, audience_country: audience });
          if (!r1.ok) return setMsg({ ok: false, text: r1.error ?? "Error" });
          const r2 = await savePrice({ price_eur: Math.round(clamp(price)), audience_country: audience });
          if (!r2.ok) return setMsg({ ok: false, text: r2.error ?? "Error" });
          if (reviewStatus === "rejected") await resubmitProfile();
          setMsg({ ok: true, text: reviewStatus === "rejected" ? "Guardado y enviado a revisión de nuevo." : "Guardado." });
          router.refresh();
        });
      }}
    >
      <div>
        <p className="label flex items-center justify-between"><span>Tipo de vídeos que haces</span><span className={`text-xs font-normal ${niches.length >= MAX_NICHES ? "text-brand" : "text-white/50"}`}>{niches.length}/{MAX_NICHES}</span></p>
        <div className="flex flex-wrap gap-2">
          {NICHES.map(([v, l]) => {
            const on = niches.includes(v);
            return (
              <button key={v} type="button" className="vz-chip disabled:cursor-not-allowed disabled:opacity-40" data-on={on} disabled={!on && niches.length >= MAX_NICHES} onClick={() => setNiches((xs) => (on ? xs.filter((x) => x !== v) : xs.length < MAX_NICHES ? [...xs, v] : xs))}>
                {l}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="lang">Idioma de tu contenido</label>
          <select id="lang" className="input" value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="audience">De dónde es la mayoría de tu audiencia</label>
          <select id="audience" className="input" value={audience} onChange={(e) => { setAudience(e.target.value); const ns = views30 > 0 ? suggestedPriceCents(views30, true, params, audienceFactor(e.target.value, params)) : null; if (ns) setPrice(ns / 100); }}>
            {AUDIENCE_COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
        </div>
      </div>
      <div className="rounded-xl border border-white/10 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm font-semibold">Tu precio por vídeo</p>
          {liveSuggested != null && <p className="text-xs text-white/50">Sugerido {formatEur(liveSuggested)} · puedes fijar entre {bounds ? formatEur(bounds.minCents) : ""} y {bounds ? formatEur(bounds.maxCents) : ""}</p>}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <input type="number" className="input max-w-28" min={bounds ? bounds.minCents / 100 : 10} max={bounds ? bounds.maxCents / 100 : 10000} step={5} value={price} onChange={(e) => setPrice(Number(e.target.value))} onBlur={() => setPrice((v) => clamp(v))} />
          {bounds && (
            <input type="range" className="vz-range flex-1" min={bounds.minCents / 100} max={bounds.maxCents / 100} step={5} value={clamp(price)} onChange={(e) => setPrice(Number(e.target.value))} style={{ "--pct": `${((clamp(price) - bounds.minCents / 100) / Math.max(1, (bounds.maxCents - bounds.minCents) / 100)) * 100}%` } as React.CSSProperties} />
          )}
        </div>
        <p className="mt-2 text-xs text-white/45">Más bajo = más campañas. Más alto = menos, pero mejor pagadas.</p>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending || niches.length === 0}>{pending ? "Guardando…" : reviewStatus === "rejected" ? "Guardar y reenviar a revisión" : "Guardar perfil"}</button>
        <MsgLine msg={msg} />
      </div>
    </form>
  );
}

export function AccessForms({ email, provider, hasPassword }: { email: string; provider: string; hasPassword: boolean }) {
  const [newEmail, setNewEmail] = useState(email);
  const [m1, setM1] = useState<Msg>(null);
  const [p1, s1] = useTransition();
  const social = provider !== "email";
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); s1(async () => { const r = await changeEmail({ email: newEmail }); setM1(r.ok ? { ok: true, text: "Te hemos enviado un correo al email nuevo para confirmarlo." } : { ok: false, text: r.error ?? "Error" }); }); }}>
        <label className="label" htmlFor="email">Email</label>
        <input id="email" type="email" className="input" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} />
        <p className="help">{social ? `Entras con ${provider}. Puedes añadir un email alternativo.` : "Tendrás que confirmar el cambio desde el correo nuevo."}</p>
        <button className="btn-secondary text-xs" disabled={p1 || newEmail === email}>{p1 ? "Enviando…" : "Cambiar email"}</button>
        <MsgLine msg={m1} />
      </form>
      <div>
        <p className="label">Contraseña</p>
        <PasswordChange hasPassword={hasPassword} />
      </div>
    </div>
  );
}

/**
 * Baja de la cuenta: pide la contraseña (si tiene una) y, si queda saldo, que confirme que renuncia a él.
 * Con historial de pagos se anonimiza y se conservan los registros económicos que obliga la ley.
 */
export function DangerZone({ hasPassword, availableLabel }: { hasPassword: boolean; availableLabel: string | null }) {
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [acceptLoss, setAcceptLoss] = useState(false);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const ready = confirm === "BORRAR" && (!hasPassword || password.length > 0) && (!availableLabel || acceptLoss);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <form action={signOut}>
          <button className="btn-secondary text-xs"><Icon name="logout" size={14} /> Cerrar sesión</button>
        </form>
        {!open && <button className="btn-ghost text-xs text-danger" onClick={() => setOpen(true)}>Borrar mi cuenta</button>}
      </div>
      {open && (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm">
          <p className="font-semibold">Esto borra tu cuenta y tus datos personales. No se puede deshacer.</p>
          <p className="mt-1 text-white/60">Si ya has cobrado o tienes vídeos aprobados, conservamos esos registros (sin tus datos de contacto) porque la ley obliga a guardar los justificantes de pago. Si tienes un cobro en curso, escríbenos antes. Escribe <strong>BORRAR</strong> para confirmar.</p>
          {availableLabel && (
            <label className="mt-3 flex items-start gap-2 rounded-lg bg-black/20 p-3 text-xs">
              <input type="checkbox" className="mt-0.5" checked={acceptLoss} onChange={(e) => setAcceptLoss(e.target.checked)} />
              <span>Tienes <strong>{availableLabel}</strong> disponibles sin cobrar. Si borras la cuenta, renuncias a ese saldo (puedes pedir el cobro antes en Mi dinero).</span>
            </label>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input className="input max-w-40" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="BORRAR" />
            {hasPassword && <input className="input max-w-48" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tu contraseña" />}
            <button className="btn-primary bg-danger text-xs hover:bg-danger" disabled={pending || !ready} onClick={() => start(async () => { const r = await deleteMyAccount({ confirm, password: password || undefined, accept_balance_loss: acceptLoss }); if (r.ok) window.location.assign(window.location.origin + "/?adios=1"); else setMsg({ ok: false, text: r.error ?? "Error" }); })}>
              {pending ? "Borrando…" : "Borrar definitivamente"}
            </button>
            <button className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
          </div>
          <MsgLine msg={msg} />
        </div>
      )}
    </div>
  );
}
