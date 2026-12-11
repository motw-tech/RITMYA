"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { platformLabel } from "@/lib/platforms";
import type { Msg } from "@/lib/creator/result";
import { submitVideoLink } from "./actions";

/**
 * Envío de un vídeo a la campaña. El creador lo publica en su red con el sound, los hashtags y las menciones de la campaña y pega aquí
 * el enlace; queda en revisión (12/11/2026) y, cuando el artista o Ritmya lo da por bueno y comprobamos la publicación,
 * se le paga al precio pactado. En modo compacto se abre con un botón y, al enviar, se cierra dejando la confirmación a la vista.
 */
export function VideoSubmit({ campaignId, platform, compact }: { campaignId: string; userId?: string; platform: string; resubmitOf?: string; compact?: boolean }) {
  const id = useId();
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const net = platformLabel(platform);

  if (!open) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" className="btn-secondary text-xs" onClick={() => { setMsg(null); setOpen(true); }}>Enviar un enlace nuevo</button>
        <FormMessage msg={msg} className="text-xs" />
      </div>
    );
  }

  const submit = () =>
    start(async () => {
      setMsg(null);
      const r = await submitVideoLink({ campaign_id: campaignId, url });
      if (r.ok) {
        setMsg({ ok: true, text: r.info ?? "Enlace enviado. Lo comprobamos y te avisamos por email." });
        setUrl("");
        if (compact) setOpen(false);
        // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
    });

  return (
    <div className="w-full space-y-3 rounded-xl border border-border bg-background p-4 text-sm">
      <p className="font-semibold">Enviar tu vídeo</p>
      <p className="text-xs text-subtle">
        Publícalo en tu cuenta vinculada de {net} con el sound, los hashtags y las menciones de la campaña y pega aquí el enlace. Queda en revisión: cuando el artista (o Ritmya) lo da por bueno, comprobamos que está publicado y te lo pagamos al precio acordado.
      </p>
      <div>
        <label className="label" htmlFor={`${id}-url`}>Enlace del vídeo publicado en {net}</label>
        <input id={`${id}-url`} className="input text-xs" placeholder="https://… (el enlace de tu vídeo publicado)" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={400} inputMode="url" enterKeyHint="send" autoCapitalize="none" autoCorrect="off" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary text-xs" disabled={pending || url.trim().length < 10} onClick={submit}>
          {pending ? "Enviando…" : "Enviar enlace"}
        </button>
        {compact && <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)} disabled={pending}>Cancelar</button>}
        <FormMessage msg={msg} className="text-xs" />
      </div>
    </div>
  );
}
