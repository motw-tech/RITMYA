"use client";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function storagePath(prefix: string, name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `${prefix}/${stamp}-${rand}-${slug(name || "archivo")}`;
}

/** Sube un archivo al bucket indicado desde el navegador (con la sesión del creador; la RLS limita a su carpeta). */
export function useUpload(bucket: "privado" | "media") {
  const [progress, setProgress] = useState<"idle" | "uploading" | "done" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const upload = async (file: File, prefix: string, opts?: { maxMb?: number; accept?: RegExp; acceptText?: string }) => {
    setError(null);
    if (opts?.accept && !opts.accept.test(file.type)) {
      setError(opts.acceptText ?? "Formato no admitido.");
      setProgress("error");
      return null;
    }
    const max = (opts?.maxMb ?? 200) * 1024 * 1024;
    if (file.size > max) {
      setError(`El archivo pesa demasiado (máximo ${opts?.maxMb ?? 200} MB).`);
      setProgress("error");
      return null;
    }
    setProgress("uploading");
    const supabase = createClient();
    const path = storagePath(prefix, file.name);
    const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      setError(`No se pudo subir: ${error.message}`);
      setProgress("error");
      return null;
    }
    setProgress("done");
    const publicUrl = bucket === "media" ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
    return { path, publicUrl };
  };

  return { upload, progress, error, reset: () => { setProgress("idle"); setError(null); } };
}
