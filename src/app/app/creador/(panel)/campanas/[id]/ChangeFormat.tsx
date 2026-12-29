"use client";
import { useState, useTransition } from "react";
import { FormatIcon } from "@/components/app/FormatIcon";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import type { Msg } from "@/lib/creator/result";
import { changeFormat } from "../actions";

/**
 * «Participas con Fotos · Cambiar de formato» (29/12/2026): antes de enviar el vídeo, a otro formato de la campaña y al
 * mismo precio. Sin otros formatos, solo dice con cuál participa.
 */
export function ChangeFormat({ campaignId, current, formats }: { campaignId: string; current: Format; formats: Format[] }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const others = formats.filter((f) => f !== current);
  const pick = (format: Format) =>
    start(async () => {
      setMsg(null);
      const r = await changeFormat({ campaign_id: campaignId, format });
      setMsg(r.ok ? { ok: true, text: r.data ?? "Formato cambiado." } : { ok: false, text: r.error ?? "No se ha podido cambiar." });
      if (r.ok) setOpen(false);
    });
  return (
    <div className="mt-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3">
        <span className="inline-flex items-center gap-1.5">Participas con <strong className="inline-flex items-center gap-1"><FormatIcon format={current} size={15} /> {FORMAT_INFO[current].label}</strong></span>
        {others.length > 0 && <button type="button" className="min-h-11 font-semibold text-brand-ink" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Cerrar" : "Cambiar de formato"}</button>}
      </div>
      {open && (
        <div className="mt-1 flex flex-wrap gap-2">
          {others.map((f) => (
            <button key={f} type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-surface px-4 font-semibold disabled:opacity-50" disabled={pending} onClick={() => pick(f)}>
              <FormatIcon format={f} size={15} /> {FORMAT_INFO[f].label}
            </button>
          ))}
          <p className="w-full text-xs text-muted">Tu precio y tu plazo no cambian. Avisamos al artista.</p>
        </div>
      )}
      <FormMessage msg={msg} className="text-sm" />
    </div>
  );
}
