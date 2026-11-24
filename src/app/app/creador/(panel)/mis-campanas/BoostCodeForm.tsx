"use client";
import { useState, useTransition } from "react";
import { sendBoostCode } from "../campanas/actions";
import { BOOST_HELP } from "@/lib/boost-code";

/**
 * Tarjeta azul «[Artista] te pide el boost code · [Campaña]» (especificación de RITMYA, Mis campañas → Solicitudes):
 * campo para pegar el código, «Enviar código» y la ayuda para generarlo en TikTok.
 */
export function BoostCodeForm({ videoId, artist, campaign, readOnly = false, web = false }: { videoId: string; artist: string; campaign: string; readOnly?: boolean; web?: boolean }) {
  // En la web (Mis vídeos) no hay clases de la app: tarjeta con borde de marca y botón principal de siempre.
  const box = web ? "rounded-xl border border-brand/40 bg-brand/[0.06] text-foreground" : "vz-app-dark";
  const btn = web ? "btn-primary min-h-11 w-full" : "vz-app-btn w-full";
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  if (msg?.ok) {
    return (
      <div className={`${box} px-4 py-4`} role="status">
        <p className="font-bold">Boost code enviado a {artist}.</p>
      </div>
    );
  }
  const id = `boost-${videoId}`;
  return (
    <form
      className={`${box} space-y-3 px-4 py-4`}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await sendBoostCode({ video_id: videoId, code });
          setMsg(r.ok ? { ok: true, text: "" } : { ok: false, text: r.error ?? "No se ha podido enviar." });
        });
      }}
    >
      <p className="text-[17px] font-extrabold leading-tight">{artist} te pide el boost code · {campaign}</p>
      <div>
        <label htmlFor={id} className="text-sm opacity-80">Código de TikTok</label>
        <input id={id} className="input mt-1 text-foreground" value={code} onChange={(e) => setCode(e.target.value)} placeholder="#…" autoComplete="off" autoCapitalize="off" spellCheck={false} required disabled={readOnly} aria-describedby={`${id}-help`} />
        <p id={`${id}-help`} className="mt-1 text-xs opacity-75">{BOOST_HELP}</p>
      </div>
      <button className={btn} disabled={pending || readOnly || !code.trim()} aria-busy={pending}>{pending ? "Enviando…" : "Enviar código"}</button>
      {msg && !msg.ok && <p role="alert" className={`text-sm font-semibold ${web ? "text-danger" : "text-[#ffb4a1]"}`}>{msg.text}</p>}
    </form>
  );
}
