"use client";
import { createContext, useContext, useState } from "react";
import { FormatIcon } from "@/components/app/FormatIcon";
import { Icon } from "@/components/app/icons";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import type { FormatBriefs } from "@/lib/campaign-form";

/**
 * Formato elegido en la ficha de campaña de la app (especificación, Detalle de campaña): los botones redondos junto al
 * título, el precio (Proposal) y los requisitos comparten el mismo formato. Sin proveedor, cada uno va por su cuenta.
 */
const Ctx = createContext<{ format: Format | null; setFormat: (f: Format) => void; list: Format[] } | null>(null);

export function AppFormatProvider({ list, initial, children }: { list: Format[]; initial: Format | null; children: React.ReactNode }) {
  const [format, setFormat] = useState<Format | null>(initial ?? list[0] ?? null);
  return <Ctx.Provider value={{ format, setFormat, list }}>{children}</Ctx.Provider>;
}

export const useAppFormat = () => useContext(Ctx);

/** Un botón redondo por formato de la campaña, con su icono y el nombre debajo; el elegido, relleno en azul. */
export function FormatButtons({ locked = false }: { /** Con propuesta hecha, el formato ya no se cambia aquí. */ locked?: boolean }) {
  const ctx = useAppFormat();
  if (!ctx || !ctx.list.length) return null;
  return (
    <div className="flex shrink-0 gap-2" role="radiogroup" aria-label="Formato">
      {ctx.list.map((f) => {
        const on = f === ctx.format;
        return (
          <button key={f} type="button" role="radio" aria-checked={on} disabled={locked && !on} onClick={() => ctx.setFormat(f)} className="flex w-14 flex-col items-center gap-1 text-[11px] font-semibold disabled:opacity-40">
            <span className={`flex h-12 w-12 items-center justify-center rounded-full border ${on ? "border-foreground bg-foreground text-cream" : "border-border bg-surface text-foreground"}`}>
              <FormatIcon format={f} size={22} />
            </span>
            {FORMAT_INFO[f].label}
          </button>
        );
      })}
    </div>
  );
}

/** Enlace al sonido del formato elegido (format_briefs) o, si no tiene uno propio, al de la campaña. */
export function FormatSound({ general, byFormat }: { general: string | null; byFormat: FormatBriefs }) {
  const f = useAppFormat()?.format;
  const own = f ? byFormat[f]?.sound_url : undefined;
  const url = own || general;
  if (!url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className="mt-0.5 inline-flex min-h-8 items-center gap-1 text-[15px] font-semibold text-brand-ink md:text-sm">
      <Icon name="music" size={15} /> <span className="vz-app-only">Sonido</span><span className="vz-web-only">Abrir el sonido</span>{own && f ? ` de ${FORMAT_INFO[f].label.toLowerCase()}` : ""}
    </a>
  );
}

/**
 * «Requisitos de la campaña» (tarjeta crema, checks azules): empieza por el formato elegido. Las instrucciones y el
 * vídeo de ejemplo de ese formato (campaigns.format_briefs) van antes del brief general; el material de la campaña
 * (campaigns.material_url) va aparte, siempre que lo haya.
 */
export function Requirements({ brief, emptyBrief, materialUrl, items, videoItem, photoItem, byFormat = {} }: { brief: React.ReactNode; /** Texto sin brief general ni del formato. */ emptyBrief?: string; materialUrl: string | null; items: React.ReactNode[]; /** Primera condición según el formato elegido: lo de los 15 segundos no vale para fotos. */ videoItem: string; photoItem: string; byFormat?: FormatBriefs }) {
  const ctx = useAppFormat();
  const f = ctx?.format ?? null;
  const label = f ? FORMAT_INFO[f].label : null;
  const own = f ? byFormat[f] : undefined;
  const example = own?.video_url || null;
  return (
    <section className="rounded-[18px] bg-cream px-5 py-5" aria-labelledby="requisitos">
      <h2 id="requisitos" className="flex items-center gap-2 text-lg font-extrabold">
        {f && <FormatIcon format={f} size={20} />} Requisitos{label ? ` · ${label}` : ""}
      </h2>
      {own?.brief && <div className="mt-3 whitespace-pre-wrap text-[15px] font-medium [overflow-wrap:anywhere]">{own.brief}</div>}
      {brief && <div className="mt-3 whitespace-pre-wrap text-[15px] text-foreground/85">{brief}</div>}
      {!brief && !own?.brief && emptyBrief && <p className="mt-3 text-[15px] text-muted">{emptyBrief}</p>}
      {(example || materialUrl) && (
        <div className="mt-3 flex flex-wrap gap-x-5">
          {example && (
            <a href={example} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-brand-ink underline-offset-4 hover:underline">
              <Icon name="play" size={16} /> Ver vídeo de ejemplo{label ? ` de ${label.toLowerCase()}` : ""}
            </a>
          )}
          {materialUrl && (
            <a href={materialUrl} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-brand-ink underline-offset-4 hover:underline">
              Material de la campaña ↗
            </a>
          )}
        </div>
      )}
      <ul className="mt-3 space-y-2.5 text-[15px]">
        {[f === "photo_trend" ? photoItem : videoItem, ...items].map((it, i) => (
          <li key={i} className="flex gap-2.5">
            <span className="mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-navy text-cream" aria-hidden="true"><Icon name="check" size={12} strokeWidth={3} /></span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{it}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
