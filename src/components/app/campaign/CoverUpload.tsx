"use client";
import { useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { confirmCampaignCover, prepareCampaignCover } from "@/lib/campaign-cover-actions";
import { CAMPAIGN_COVER_ACCEPT, CAMPAIGN_COVER_MAX_MB, CAMPAIGN_COVER_TYPES } from "@/lib/campaign-cover";
import { CoverCropper } from "./CoverCropper";

/**
 * Portada de la campaña: se sube una imagen (jpg, png, webp o gif) desde el ordenador o el móvil y su URL pública va
 * en el campo oculto `cover_url` del formulario. Las campañas antiguas con una URL externa la siguen enseñando.
 * Antes de subirla (10/11/2026) se elige qué parte se ve con la forma real de la portada (CoverCropper); los GIF se suben
 * tal cual para no perder la animación.
 */
export function CoverUpload({ defaultValue, orgId }: { defaultValue: string | null | undefined; /** Organización de la campaña (panel del artista): el servidor exige su permiso de campañas. */ orgId?: string }) {
  const [url, setUrl] = useState(defaultValue ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const [cropping, setCropping] = useState<File | null>(null);

  function pick(file: File) {
    setError(null);
    if (input.current) input.current.value = "";
    if (!(file.type in CAMPAIGN_COVER_TYPES)) return setError("Sube una imagen jpg, png, webp o gif.");
    if (file.size > CAMPAIGN_COVER_MAX_MB * 1024 * 1024) return setError(`La imagen puede pesar como máximo ${CAMPAIGN_COVER_MAX_MB} MB.`);
    if (file.type === "image/gif") return void upload(file);
    setCropping(file);
  }

  async function upload(file: File) {
    setError(null);
    if (!(file.type in CAMPAIGN_COVER_TYPES)) return setError("Sube una imagen jpg, png, webp o gif.");
    if (file.size > CAMPAIGN_COVER_MAX_MB * 1024 * 1024) return setError(`La imagen puede pesar como máximo ${CAMPAIGN_COVER_MAX_MB} MB.`);
    setBusy(true);
    try {
      const prep = await prepareCampaignCover({ name: file.name, size: file.size, type: file.type, orgId });
      if (!prep.ok) return setError(prep.error);
      const { error: upError } = await createClient().storage.from("media").uploadToSignedUrl(prep.path, prep.token, file, { contentType: file.type, cacheControl: "31536000" });
      if (upError) return setError(`No se pudo subir: ${upError.message}`);
      const check = await confirmCampaignCover(prep.path, orgId);
      if (!check.ok) return setError(check.error ?? "El archivo no es válido.");
      setUrl(prep.publicUrl);
    } catch {
      setError("No se pudo subir la imagen. Inténtalo de nuevo.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div>
      <span className="label" id="cover_label">Portada (imagen o GIF)</span>
      <input type="hidden" name="cover_url" value={url} />
      <div className="flex flex-wrap items-center gap-3">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="Portada de la campaña" className="aspect-[16/10] h-24 shrink-0 rounded-xl border border-border object-cover" />
        ) : (
          <div className="flex aspect-[16/10] h-24 shrink-0 items-center justify-center rounded-xl border border-dashed border-current/30 text-3xl opacity-60" aria-hidden="true">🎵</div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-sm" disabled={busy || !!cropping} aria-describedby="cover_label" onClick={() => input.current?.click()}>
            {busy ? "Subiendo…" : url ? "Cambiar imagen" : "Subir imagen"}
          </button>
          {url && !busy && (
            <button type="button" className="btn-secondary text-sm" onClick={() => setUrl("")}>Quitar</button>
          )}
        </div>
        <input ref={input} type="file" accept={CAMPAIGN_COVER_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) pick(f); }} />
      </div>
      {cropping && (
        <div className="mt-3">
          <CoverCropper file={cropping} onCancel={() => setCropping(null)} onDone={(f) => { setCropping(null); void upload(f); }} />
        </div>
      )}
      {error ? <p className="mt-1 text-sm text-danger" role="alert">{error}</p> : <p className="help">jpg, png, webp o gif, máximo {CAMPAIGN_COVER_MAX_MB} MB. Antes de subirla eliges qué parte se ve. Si no pones ninguna, se usa un fondo de la marca.</p>}
    </div>
  );
}
