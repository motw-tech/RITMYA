"use client";
import { useId, useState, useTransition } from "react";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { Msg } from "@/lib/creator/result";
import { submitVideoLink } from "../videos/actions";
import { submitPublication } from "../videos/publication-actions";

/**
 * «Enlace de tu TikTok» + «Enviar vídeo» en Mis campañas → Pendientes de publicar (especificación, fase 2). Con
 * `videoId` corrige el enlace de un vídeo ya aprobado (submitPublication); si no, envía el vídeo a la campaña
 * (submitVideoLink), también para volver a enviarlo tras un rechazo.
 */
export function PublishLink({ campaignId, videoId, label, photo = false }: { campaignId: string; videoId?: string; label?: string; /** Participa con fotos: el enlace es de una publicación de fotos. */ photo?: boolean }) {
  const id = useId();
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const send = () =>
    start(async () => {
      setMsg(null);
      const r = videoId ? await submitPublication({ video_id: videoId, url }) : await submitVideoLink({ campaign_id: campaignId, url });
      if (r.ok) {
        setUrl("");
        setMsg({ ok: true, text: r.info ?? "Enviado. Lo comprobamos y te avisamos." });
        // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido enviar." });
    });
  return (
    <div className="mt-3 space-y-2">
      <label className="block text-sm font-semibold" htmlFor={`${id}-url`}>Enlace de tu TikTok</label>
      <input id={`${id}-url`} className="input min-h-12 w-full text-[15px]" placeholder={`https://www.tiktok.com/@tu_usuario/${photo ? "photo" : "video"}/…`} value={url} onChange={(e) => setUrl(e.target.value)} maxLength={400} inputMode="url" enterKeyHint="send" autoCapitalize="none" autoCorrect="off" />
      <button type="button" className="vz-app-btn w-full" disabled={pending || url.trim().length < 10} onClick={send}>{pending ? "Enviando…" : label ?? (photo ? "Enviar fotos" : "Enviar vídeo")}</button>
      <FormMessage msg={msg} className="text-sm" />
    </div>
  );
}
