"use client";
import { useState, useTransition } from "react";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { platformLabel, type ProductPlatform } from "@/lib/platforms";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { NICHES } from "@/lib/niches";
import { ConfirmButton } from "@/components/app/ConfirmButton";
import { addMacroToCampaign, type MacroResult } from "./actions";

export interface MacroView {
  id: string;
  name: string;
  avatar: string | null;
  niches: string[];
  /** Precio por vídeo como lo paga la organización (con su servicio). */
  priceCents: number;
  accounts: { platform: ProductPlatform; handle: string; followers: number | null; median: number | null }[];
}
export interface MacroCampaign {
  id: string;
  name: string;
  platforms: ProductPlatform[];
  /** Formatos con CPM de la campaña (si va por formatos, hay que elegir uno). */
  formats: Format[];
  /** «Elegid vosotros»: la propuesta queda para que la acepte Ritmya. */
  ritmya: boolean;
}

const nicheLabel = (k: string) => NICHES.find(([key]) => key === k)?.[1] ?? k;

export function MacroCard({ macro, campaigns }: { macro: MacroView; campaigns: MacroCampaign[] }) {
  const [campaignId, setCampaignId] = useState(campaigns[0]?.id ?? "");
  const campaign = campaigns.find((c) => c.id === campaignId) ?? null;
  const platforms = macro.accounts.map((a) => a.platform).filter((p, i, all) => all.indexOf(p) === i && (!campaign || campaign.platforms.includes(p)));
  const [platform, setPlatform] = useState<string>("");
  const [format, setFormat] = useState<string>("");
  const [result, setResult] = useState<MacroResult | null>(null);
  const [pending, start] = useTransition();
  const chosenPlatform = platforms.includes(platform as ProductPlatform) ? platform : (platforms[0] ?? "");
  const chosenFormat = campaign?.formats.includes(format as Format) ? format : (campaign?.formats[0] ?? "");
  const ready = !!campaign && !!chosenPlatform && (!campaign.formats.length || !!chosenFormat);

  const add = () =>
    start(async () => {
      setResult(null);
      setResult(await addMacroToCampaign({ creator_id: macro.id, campaign_id: campaignId, platform: chosenPlatform as ProductPlatform, format: (chosenFormat || null) as Format | null }));
    });

  return (
    <article className="flex min-w-0 flex-col rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[0_1px_2px_rgba(16,17,20,0.04)]">
      <div className="flex items-start gap-3">
        {macro.avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={macro.avatar} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-foreground/[0.07] text-lg font-semibold">{macro.name.charAt(0).toUpperCase()}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold [overflow-wrap:anywhere]">{macro.name}</p>
          {macro.niches.length > 0 && <p className="text-xs text-muted">{macro.niches.map(nicheLabel).join(" · ")}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-lg font-semibold">{formatMoney(macro.priceCents)}</p>
          <p className="text-[11px] text-muted">por vídeo, fijo</p>
        </div>
      </div>

      <ul className="mt-3 space-y-1 text-sm">
        {macro.accounts.map((a) => (
          <li key={`${a.platform}-${a.handle}`} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-medium">{platformLabel(a.platform)}</span>
            <span className="min-w-0 text-muted [overflow-wrap:anywhere]">@{a.handle}</span>
            <span className="ml-auto text-xs text-muted">
              {a.followers != null ? `${formatNumber(a.followers)} seguidores` : ""}
              {a.median != null ? ` · ${formatNumber(a.median)} views de media` : ""}
            </span>
          </li>
        ))}
      </ul>

      {campaigns.length > 0 && (
        <div className="mt-4 grid gap-2 border-t border-border pt-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label" htmlFor={`mc-campaign-${macro.id}`}>Añadir a la campaña</label>
            <select id={`mc-campaign-${macro.id}`} className="input" value={campaignId} onChange={(e) => { setCampaignId(e.target.value); setResult(null); }}>
              {campaigns.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor={`mc-platform-${macro.id}`}>Red</label>
            <select id={`mc-platform-${macro.id}`} className="input" value={chosenPlatform} onChange={(e) => setPlatform(e.target.value)} disabled={!platforms.length}>
              {platforms.length ? platforms.map((p) => (<option key={p} value={p}>{platformLabel(p)}</option>)) : <option value="">Sin red en común con la campaña</option>}
            </select>
          </div>
          {campaign && campaign.formats.length > 0 && (
            <div>
              <label className="label" htmlFor={`mc-format-${macro.id}`}>Formato</label>
              <select id={`mc-format-${macro.id}`} className="input" value={chosenFormat} onChange={(e) => setFormat(e.target.value)}>
                {campaign.formats.map((f) => (<option key={f} value={f}>{FORMAT_INFO[f].label}</option>))}
              </select>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <ConfirmButton
              label={pending ? "Añadiendo…" : "Añadir a la campaña"}
              className="btn-primary"
              disabled={!ready}
              pending={pending}
              onConfirm={add}
              confirmLabel="Sí, añadir"
              effect={campaign?.ritmya
                ? `En «${campaign.name}» decide Ritmya: se lo pedimos y te avisamos. Su precio, ${formatMoney(macro.priceCents)} por vídeo, se reserva de la bolsa al aceptarlo.`
                : `${macro.name} entra en «${campaign?.name ?? ""}» y se reservan ${formatMoney(macro.priceCents)} de la bolsa para su vídeo.`}
            />
            {result && <p role="status" className={`text-sm ${result.ok ? "text-ok" : "text-danger"}`}>{result.ok ? result.info : result.error}</p>}
          </div>
        </div>
      )}
    </article>
  );
}
