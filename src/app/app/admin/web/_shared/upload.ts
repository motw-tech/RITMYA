"use client";
import { createClient } from "@/lib/supabase/client";
import type { MediaFolder } from "@/lib/site-content";
import { confirmUpload, prepareUpload, type UploadKind } from "./actions";

/** Tipos y tamaños que acepta cada clase de archivo (el servidor y el bucket lo vuelven a comprobar). */
export const ACCEPT: Record<UploadKind, { accept: string; maxMb: number; label: string }> = {
  image: { accept: "image/png,image/jpeg,image/webp", maxMb: 10, label: "jpg, png o webp, máximo 10 MB" },
  icon: { accept: "image/png,image/x-icon,image/vnd.microsoft.icon,.ico", maxMb: 1, label: "png o ico, máximo 1 MB" },
  video: { accept: "video/mp4", maxMb: 15, label: "mp4 (H.264), máximo 15 MB" },
};

export type UploadResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Sube un archivo al bucket media: el servidor autoriza (rol, carpeta, tipo, tamaño) y da una URL firmada,
 * el navegador sube con ella y el servidor comprueba la cabecera real del archivo.
 * No borra nada: el archivo anterior se elimina al guardar, cuando ya no está referenciado.
 */
export async function uploadMedia(file: File, folder: MediaFolder, kind: UploadKind): Promise<UploadResult> {
  const rule = ACCEPT[kind];
  const type = file.type || (kind === "icon" && /\.ico$/i.test(file.name) ? "image/x-icon" : "");
  if (file.size > rule.maxMb * 1024 * 1024) return { ok: false, error: `Máximo ${rule.maxMb} MB por archivo.` };
  const prep = await prepareUpload({ folder, kind, name: file.name, size: file.size, type });
  if (!prep.ok) return prep;
  const { error } = await createClient().storage.from("media").uploadToSignedUrl(prep.path, prep.token, file, { contentType: type, cacheControl: "31536000" });
  if (error) return { ok: false, error: `No se pudo subir: ${error.message}` };
  const check = await confirmUpload(prep.path, kind);
  if (!check.ok) return { ok: false, error: check.error ?? "El archivo no es válido." };
  return { ok: true, url: prep.publicUrl };
}

/** Portada de un vídeo: fotograma inicial en jpg (máx. 720 px de ancho), generado en el navegador al subirlo. */
export async function posterFromVideo(file: File): Promise<File | null> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  try {
    v.muted = true;
    v.playsInline = true;
    v.preload = "auto";
    v.src = url;
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error("vídeo"));
      setTimeout(() => reject(new Error("tiempo")), 10000);
    });
    v.currentTime = Math.min(0.5, (v.duration || 1) / 2);
    await new Promise<void>((resolve) => {
      v.onseeked = () => resolve();
      setTimeout(resolve, 3000);
    });
    const scale = Math.min(1, 720 / (v.videoWidth || 720));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round((v.videoWidth || 720) * scale);
    canvas.height = Math.round((v.videoHeight || 1280) * scale);
    canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, "")}-portada.jpg`, { type: "image/jpeg" }) : null;
  } catch {
    return null;
  } finally {
    v.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}
