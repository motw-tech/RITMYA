"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { decidePublicationOrg, recheckPublicationOrg } from "@/app/app/artista/publication-actions";
import { decidePublicationAdmin, recheckPublicationAdmin, recordViewsAdmin, restorePublicationAdmin } from "@/app/app/admin/(plataforma)/campanas/publication-actions";

type R = { ok: boolean; error?: string; info?: string };

/**
 * Revisión manual del enlace publicado (organización o admin) y, para el admin, views anotadas a mano (#291, #146).
 * `canDecide`: el enlace está pegado y pendiente o marcado como no válido. `canMeasure`: publicado y verificado.
 * `canRestore`: marcado como retirado de la red (el admin lo puede restaurar si fue un error).
 * `url` y `status`: el enlace y el estado que se están viendo; la decisión los lleva y no se aplica si han cambiado
 * (el creador pegó otro enlace o alguien decidió antes).
 */
export function PublicationControls({ videoId, by, canDecide, canRecheck, canMeasure, canRestore, url, status }: { videoId: string; by: "org" | "admin"; canDecide: boolean; canRecheck: boolean; canMeasure?: boolean; canRestore?: boolean; url?: string | null; status?: string | null }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "approve" | "reject" | "views" | "restore">("idle");
  const [note, setNote] = useState("");
  const [views, setViews] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<R>) =>
    start(async () => {
      const r = await fn();
      setMsg({ ok: r.ok, text: r.info ?? r.error ?? "" });
      if (r.ok) {
        setMode("idle");
        router.refresh();
      }
    });
  const decide = (ok: boolean) => run(() => (by === "org" ? decidePublicationOrg : decidePublicationAdmin)({ video_id: videoId, ok, note: ok ? undefined : note, expected_url: url ?? null, expected_status: status ?? null }));
  const recheck = () => run(() => (by === "org" ? recheckPublicationOrg : recheckPublicationAdmin)(videoId));

  if (!canDecide && !canMeasure && !(by === "admin" && canRestore)) return null;
  return (
    <div className="mt-2 space-y-2 text-xs">
      {mode === "idle" && (
        <div className="flex flex-wrap gap-1.5">
          {canDecide && (
            <>
              <button className="btn-primary text-xs" disabled={pending} onClick={() => setMode("approve")}>Publicación correcta</button>
              <button className="btn-ghost text-xs text-danger" disabled={pending} onClick={() => setMode("reject")}>No cumple</button>
              {canRecheck && <button className="btn-ghost text-xs" disabled={pending} onClick={recheck}>{pending ? "Comprobando…" : "Comprobar ahora"}</button>}
            </>
          )}
          {by === "admin" && canMeasure && <button className="btn-ghost text-xs" onClick={() => setMode("views")}>Anotar views</button>}
          {by === "admin" && canRestore && <button className="btn-ghost text-xs" onClick={() => setMode("restore")}>Restaurar publicación</button>}
        </div>
      )}
      {mode === "approve" && (
        <div className="flex flex-wrap items-center gap-2">
          <p className="w-full">¿Confirmas que la publicación cumple? Si la campaña paga al publicar, en este momento se carga su precio y el creador cobra.</p>
          <button className="btn-primary text-xs" disabled={pending} aria-busy={pending} onClick={() => decide(true)}>{pending ? "Guardando…" : "Sí, es correcta"}</button>
          <button className="btn-ghost text-xs" disabled={pending} onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {mode === "reject" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input max-w-80" placeholder="Qué falla (lo verá el creador): cuenta, sound, hashtags…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <button className="btn-secondary text-xs text-danger" disabled={pending || note.trim().length < 3} onClick={() => decide(false)}>Enviar al creador</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {mode === "views" && (
        <div className="flex flex-wrap items-center gap-2">
          <input type="number" min={0} className="input max-w-36" placeholder="Views" value={views} onChange={(e) => setViews(e.target.value)} />
          <button className="btn-secondary text-xs" disabled={pending || views === ""} onClick={() => run(() => recordViewsAdmin({ video_id: videoId, views: Number(views) }))}>Guardar views</button>
          <button className="btn-ghost text-xs text-danger" disabled={pending} onClick={() => run(() => recordViewsAdmin({ video_id: videoId, views: null, removed: true }))}>Ya no está publicado</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {mode === "restore" && (
        <div className="flex flex-wrap items-center gap-2">
          <input className="input max-w-80" placeholder="Por qué se restaura (p. ej. sigue publicado, fallo al medir)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
          <button className="btn-secondary text-xs" disabled={pending || note.trim().length < 3} onClick={() => run(() => restorePublicationAdmin({ video_id: videoId, note }))}>Restaurar</button>
          <button className="btn-ghost text-xs" onClick={() => setMode("idle")}>Cancelar</button>
        </div>
      )}
      {msg && <p className={msg.ok ? "text-ok" : "text-danger"}>{msg.text}</p>}
    </div>
  );
}
