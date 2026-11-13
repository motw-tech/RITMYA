"use client";
import { useActionState, useId } from "react";
import { FormMsg } from "@/components/app/FormMsg";
import type { ActionState } from "@/lib/action-state";
import { proposeForCreatorAdmin, sendVideoLinkAdmin } from "./actions";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";

/**
 * Actuar en nombre de un creador (decisiones del 07/11/2026): presentar su propuesta o enviar el enlace de su vídeo.
 * El creador y el artista ven que lo hizo Ritmya.
 */
/** `formats`: los de la campaña (13/11/2026); con ellos, la propuesta lleva el formato que hará el creador. */
export function OnBehalfForms({ campaignId, accepted, formats = [] }: { campaignId: string; accepted: { id: string; name: string }[]; formats?: Format[] }) {
  const id = useId();
  const [ps, propose, pp] = useActionState(proposeForCreatorAdmin, {} as ActionState);
  const [vs, send, vp] = useActionState(sendVideoLinkAdmin, {} as ActionState);
  return (
    <div className="space-y-4 text-sm">
      <form action={propose} className="space-y-2">
        <input type="hidden" name="campaign_id" value={campaignId} />
        <p className="font-medium">Presentar la propuesta de un creador</p>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor={`${id}-who`}>Email o @ del creador</label>
          <input id={`${id}-who`} name="who" className="input max-w-60" placeholder="Email o @ del creador" required />
          <label className="sr-only" htmlFor={`${id}-eur`}>Precio por vídeo en euros</label>
          <input id={`${id}-eur`} name="price_eur" type="number" min={1} step={1} className="input max-w-32" placeholder="Precio €" required />
          {formats.length > 0 && (
            <>
              <label className="sr-only" htmlFor={`${id}-fmt`}>Formato</label>
              <select id={`${id}-fmt`} name="format" className="input max-w-40" required defaultValue={formats.length === 1 ? formats[0] : ""}>
                <option value="" disabled>Formato…</option>
                {formats.map((f) => (<option key={f} value={f}>{FORMAT_INFO[f].label}</option>))}
              </select>
            </>
          )}
          <input name="note" className="input max-w-72" placeholder="Nota (opcional, la verá)" maxLength={300} />
          <button className="btn-secondary" disabled={pp}>{pp ? "Enviando…" : "Enviar propuesta"}</button>
        </div>
        <FormMsg state={ps} />
      </form>
      {accepted.length > 0 && (
        <form action={send} className="space-y-2 border-t border-border pt-4">
          <input type="hidden" name="campaign_id" value={campaignId} />
          <p className="font-medium">Enviar el enlace de un vídeo publicado</p>
          <div className="flex flex-wrap gap-2">
            <label className="sr-only" htmlFor={`${id}-cr`}>Creador</label>
            <select id={`${id}-cr`} name="creator_id" className="input max-w-56" required defaultValue="">
              <option value="" disabled>Creador…</option>
              {accepted.map((a) => (<option key={a.id} value={a.id}>{a.name}</option>))}
            </select>
            <label className="sr-only" htmlFor={`${id}-url`}>Enlace del vídeo</label>
            <input id={`${id}-url`} name="url" className="input min-w-64 flex-1" placeholder="https://www.tiktok.com/@…/video/…" required inputMode="url" />
            <button className="btn-secondary" disabled={vp}>{vp ? "Enviando…" : "Enviar enlace"}</button>
          </div>
          <FormMsg state={vs} />
        </form>
      )}
      <p className="text-xs text-muted">Queda registrado y el creador lo ve como hecho por Ritmya en su nombre.</p>
    </div>
  );
}
