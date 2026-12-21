"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { platformLabel, type ProductPlatform } from "@/lib/platforms";
import { nicheLabel } from "@/lib/niches";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { proposeToMacro, withdrawMacroProposal, type MacroResult } from "./actions";

export interface MacroView {
  id: string;
  name: string;
  avatar: string | null;
  niches: string[];
  /** Precio por vídeo como lo paga la organización (con su servicio dentro). */
  priceCents: number;
  /** Lo que baja el saldo libre por vídeo (como el saldo: neto ÷ (1 − %), docs/precios-y-comisiones.md §3). */
  reserveCents: number;
  /** Lo que cobra el creador por vídeo y el % de servicio con que se ha calculado lo de arriba: la propuesta los
   *  confirma, y si Ritmya los ha cambiado entretanto no se reserva nada (DIN-01, auditoría final). */
  netCents: number;
  servicePct: number;
  accounts: { platform: ProductPlatform; handle: string; followers: number | null; median: number | null }[];
}


export function MacroCard({ orgId, macro, canPropose, type = "macro" }: { orgId: string; macro: MacroView; canPropose: boolean; /** Bloque 6b: creador de contenido de música (guion → borrador → publicar). */ type?: "macro" | "music" }) {
  const platforms = macro.accounts.map((a) => a.platform).filter((p, i, all) => all.indexOf(p) === i);
  const [open, setOpen] = useState(false);
  const [videos, setVideos] = useState(1);
  const [result, setResult] = useState<MacroResult | null>(null);
  const [pending, start] = useTransition();
  const id = (k: string) => `mc-${k}-${macro.id}`;
  const total = macro.priceCents * Math.max(1, videos || 1);
  const reserved = macro.reserveCents * Math.max(1, videos || 1);

  const submit = (form: HTMLFormElement) => {
    const f = new FormData(form);
    const s = (k: string) => String(f.get(k) ?? "");
    start(async () => {
      setResult(null);
      const r = await proposeToMacro({
        org_id: orgId,
        creator_id: macro.id,
        name: s("name"),
        song_title: s("song_title"),
        sound_url: s("sound_url"),
        brief: s("brief"),
        platform: s("platform") as ProductPlatform,
        videos: Number(s("videos")),
        end_date: s("end_date"),
        type,
        expected_unit_cents: macro.netCents,
        expected_service_pct: macro.servicePct,
      });
      setResult(r);
      // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
      if (r.ok) setOpen(false);
    });
  };

  return (
    <article className="flex min-w-0 flex-col rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(16,17,20,0.04)]">
      <div className="flex items-start gap-3">
        {macro.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={macro.avatar} alt="" loading="lazy" decoding="async" className="h-12 w-12 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-foreground/[0.07] text-lg font-semibold">{macro.name.charAt(0).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold [overflow-wrap:anywhere]">{macro.name}</p>
          {macro.niches.length > 0 && <p className="text-xs text-muted">{macro.niches.map(nicheLabel).join(" · ")}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-lg font-semibold">{formatMoney(macro.priceCents)}</p>
          <p className="text-[11px] text-muted">por vídeo</p>
        </div>
      </div>

      <ul className="mt-3 space-y-1 text-sm">
        {macro.accounts.map((a) => (
          <li key={`${a.platform}-${a.handle}`} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{platformLabel(a.platform)}</span>
            <span className="min-w-0 text-muted [overflow-wrap:anywhere]">@{a.handle}</span>
            <span className="ml-auto text-xs text-muted">
              {a.followers != null ? `${formatNumber(a.followers)} seguidores` : ""}
              {a.median != null ? ` · ${formatNumber(a.median)} views de mediana` : ""}
            </span>
          </li>
        ))}
      </ul>

      {result?.ok && !open && <p role="status" className="mt-3 text-sm text-ok">{result.info}</p>}
      {canPropose && platforms.length > 0 && !open && (
        <button type="button" className="btn-primary mt-4 self-start" onClick={() => { setOpen(true); setResult(null); }}>Proponer colaboración</button>
      )}
      {open && (
        <form
          className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-2"
          onSubmit={(e) => { e.preventDefault(); }}
        >
          <div className="sm:col-span-2">
            <label className="label" htmlFor={id("name")}>Nombre de la colaboración</label>
            <input id={id("name")} name="name" className="input" required maxLength={120} placeholder="Ej.: Lanzamiento «Mi canción»" />
          </div>
          <div>
            <label className="label" htmlFor={id("song_title")}>Canción (opcional)</label>
            <input id={id("song_title")} name="song_title" className="input" maxLength={120} />
          </div>
          <div>
            <label className="label" htmlFor={id("sound_url")}>Enlace del audio (opcional)</label>
            <input id={id("sound_url")} name="sound_url" type="url" inputMode="url" className="input" placeholder="https://…" />
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor={id("brief")}>Qué quieres en los vídeos</label>
            <textarea id={id("brief")} name="brief" className="input min-h-24" required minLength={10} maxLength={4000} />
          </div>
          <div>
            <label className="label" htmlFor={id("platform")}>Red</label>
            <select id={id("platform")} name="platform" className="input" defaultValue={platforms[0]}>
              {platforms.map((p) => (<option key={p} value={p}>{platformLabel(p)}</option>))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={id("videos")}>Vídeos</label>
            <input id={id("videos")} name="videos" type="number" inputMode="numeric" min={1} max={20} step={1} className="input" value={videos} onChange={(e) => setVideos(Number(e.target.value))} required />
          </div>
          <div>
            <label className="label" htmlFor={id("end_date")}>Fecha límite (opcional)</label>
            <input id={id("end_date")} name="end_date" type="date" className="input" />
            <p className="help">Sin fecha: un mes desde hoy.</p>
          </div>
          <div className="self-end rounded-lg bg-foreground/[0.04] px-3 py-2 text-sm">
            <p className="text-xs text-muted">Total</p>
            <p className="text-lg font-semibold">{formatMoney(total)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <ConfirmButton
              label={pending ? "Enviando…" : "Enviar propuesta"}
              className="btn-primary"
              pending={pending}
              confirmLabel="Sí, enviar"
              effect={`Se reservan ${formatMoney(reserved)} de tu saldo mientras ${macro.name} responde. Si la rechaza o la retiras, vuelven a estar libres.`}
              onConfirm={() => {
                const form = document.getElementById(id("name"))?.closest("form");
                if (form && form.reportValidity()) submit(form);
              }}
            />
            <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
            {result && !result.ok && <p role="alert" className="text-sm text-danger">{result.error}</p>}
          </div>
        </form>
      )}
    </article>
  );
}

export function WithdrawProposal({ campaignId }: { campaignId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <ConfirmButton
        label="Retirar"
        className="btn-ghost text-xs"
        danger
        pending={pending}
        confirmLabel="Sí, retirar"
        effect="Se cancela la propuesta y el saldo reservado vuelve a estar libre."
        popover
        onConfirm={() => start(async () => {
          const r = await withdrawMacroProposal({ campaign_id: campaignId });
          if (!r.ok) {
            setError(r.error ?? "No se ha podido retirar.");
            router.refresh();
          }
        })}
      />
      {error && <span role="alert" className="text-xs text-danger">{error}</span>}
    </span>
  );
}
