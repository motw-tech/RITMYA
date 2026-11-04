"use client";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { supabasePublicEnv } from "@/lib/env";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);

export function storagePath(prefix: string, name: string) {
  const stamp = new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
  const rand = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 8);
  return `${prefix}/${stamp}-${rand}-${slug(name || "archivo")}`;
}

/** Mensaje en español para un fallo de subida (sin el texto técnico de Storage, #125). */
export function uploadErrorText(status: number | null, message = ""): string {
  if (status === 413 || /size|too large|exceed/i.test(message)) return "El archivo pesa demasiado.";
  if (status === 415 || /mime|type/i.test(message)) return "Ese tipo de archivo no se admite.";
  if (status === 401 || status === 403 || /security|policy|unauthor/i.test(message)) return "No se ha podido subir: comprueba el tipo de archivo o recarga la página (puede que tu sesión haya caducado).";
  if (status === 409) return "Ese archivo ya existe. Vuelve a intentarlo.";
  if (status === 0 || /network|fetch/i.test(message)) return "Se ha cortado la conexión. Vuelve a pulsar para continuar donde se quedó.";
  return "No se ha podido subir el archivo. Inténtalo de nuevo.";
}

/* ---------- Subida reanudable (protocolo TUS de Supabase Storage, #122) ---------- */

/** Supabase exige trozos de 6 MB exactos (salvo el último). */
const CHUNK = 6 * 1024 * 1024;
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const resumeKey = (bucket: string, prefix: string, f: File) => `vz-upload:${bucket}:${prefix}:${f.name}:${f.size}:${f.lastModified}`;

class UploadError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function readStore(key: string): { url: string; path: string } | null {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as { url: string; path: string }) : null;
  } catch {
    return null;
  }
}
function writeStore(key: string, v: { url: string; path: string } | null) {
  try {
    if (v) localStorage.setItem(key, JSON.stringify(v));
    else localStorage.removeItem(key);
  } catch {
    /* sin almacenamiento: no se podrá reanudar tras recargar, pero sí dentro de la misma subida */
  }
}

/** Envía un trozo con XMLHttpRequest para tener el progreso de los bytes. Devuelve el nuevo offset. */
function patchChunk(url: string, headers: Record<string, string>, offset: number, blob: Blob, onBytes: (n: number) => void, signal: AbortSignal): Promise<number> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PATCH", url);
    for (const [k, v] of Object.entries({ ...headers, "Upload-Offset": String(offset), "Content-Type": "application/offset+octet-stream" })) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () => (xhr.status === 204 || xhr.status === 200 ? resolve(Number(xhr.getResponseHeader("Upload-Offset") ?? offset + blob.size)) : reject(new UploadError(xhr.status, xhr.responseText)));
    xhr.onerror = () => reject(new UploadError(0, "network"));
    const abort = () => xhr.abort();
    signal.addEventListener("abort", abort, { once: true });
    xhr.onabort = () => reject(new DOMException("Cancelado", "AbortError"));
    xhr.send(blob);
  });
}

async function tusUpload(bucket: string, prefix: string, file: File, onProgress: (pct: number) => void, signal: AbortSignal): Promise<string> {
  const supabase = createClient();
  const { url: base, anonKey } = supabasePublicEnv();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new UploadError(401, "sin sesión");
  const headers = { Authorization: `Bearer ${token}`, apikey: anonKey, "Tus-Resumable": "1.0.0" };
  const key = resumeKey(bucket, prefix, file);

  // ¿Hay una subida a medias del mismo archivo? Se continúa desde donde se quedó.
  let saved = readStore(key);
  let offset = 0;
  if (saved) {
    const head = await fetch(saved.url, { method: "HEAD", headers, signal }).catch(() => null);
    if (head?.ok && head.headers.get("Upload-Offset")) offset = Number(head.headers.get("Upload-Offset"));
    else saved = null;
  }
  if (!saved) {
    const path = storagePath(prefix, file.name);
    const res = await fetch(`${base}/storage/v1/upload/resumable`, {
      method: "POST",
      signal,
      headers: {
        ...headers,
        "Upload-Length": String(file.size),
        "Upload-Metadata": `bucketName ${b64(bucket)},objectName ${b64(path)},contentType ${b64(file.type)},cacheControl ${b64("3600")}`,
        "x-upsert": "false",
      },
    });
    const location = res.headers.get("Location");
    if (res.status !== 201 || !location) throw new UploadError(res.status, await res.text().catch(() => ""));
    saved = { url: new URL(location, base).toString(), path };
    writeStore(key, saved);
  }

  let retries = 0;
  while (offset < file.size) {
    const blob = file.slice(offset, offset + CHUNK);
    try {
      offset = await patchChunk(saved.url, headers, offset, blob, (n) => onProgress(Math.min(99, Math.round(((offset + n) / file.size) * 100))), signal);
      retries = 0;
      onProgress(Math.min(99, Math.round((offset / file.size) * 100)));
    } catch (e) {
      if (signal.aborted || !(e instanceof UploadError) || (e.status !== 0 && e.status < 500) || retries >= 5) throw e;
      // Corte de red o error temporal: espera y pregunta al servidor cuánto tiene antes de seguir.
      retries++;
      await new Promise((r) => setTimeout(r, [1000, 3000, 5000, 10000, 20000][retries - 1]));
      const head = await fetch(saved.url, { method: "HEAD", headers, signal }).catch(() => null);
      if (head?.ok) offset = Number(head.headers.get("Upload-Offset") ?? offset);
    }
  }
  writeStore(key, null);
  return saved.path;
}

export type UploadState = "idle" | "uploading" | "done" | "error";

/**
 * Sube un archivo al bucket indicado desde el navegador, con la sesión del creador (la RLS limita a su carpeta y al
 * tipo de archivo de cada carpeta). Los archivos grandes van por subida reanudable con porcentaje, botón de cancelar
 * y aviso si se intenta cerrar la página (#122). El servidor vuelve a comprobar tipo y tamaño (#104).
 */
export function useUpload(bucket: "privado" | "media") {
  const [state, setState] = useState<UploadState>("idle");
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Aviso al cerrar o recargar la página durante la subida.
  useEffect(() => {
    if (state !== "uploading") return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [state]);

  const upload = async (file: File, prefix: string, opts?: { maxMb?: number; accept?: RegExp; acceptText?: string }) => {
    setError(null);
    if (opts?.accept && !opts.accept.test(file.type)) {
      setError(opts.acceptText ?? "Formato no admitido.");
      setState("error");
      return null;
    }
    const max = (opts?.maxMb ?? 200) * 1024 * 1024;
    if (file.size > max) {
      setError(`El archivo pesa demasiado (máximo ${opts?.maxMb ?? 200} MB).`);
      setState("error");
      return null;
    }
    setState("uploading");
    setPercent(0);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const supabase = createClient();
    try {
      let path: string;
      if (file.size > CHUNK) {
        path = await tusUpload(bucket, prefix, file, setPercent, ctrl.signal);
      } else {
        path = storagePath(prefix, file.name);
        const { error: e } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
        if (e) throw new UploadError(Number((e as { statusCode?: string }).statusCode ?? 0), e.message);
      }
      setPercent(100);
      setState("done");
      const publicUrl = bucket === "media" ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
      return { path, publicUrl };
    } catch (e) {
      setState("error");
      setPercent(null);
      if (e instanceof DOMException && e.name === "AbortError") setError("Subida cancelada.");
      else setError(e instanceof UploadError ? uploadErrorText(e.status, e.message) : uploadErrorText(null, e instanceof Error ? e.message : ""));
      return null;
    } finally {
      abortRef.current = null;
    }
  };

  const cancel = () => abortRef.current?.abort();
  const reset = () => {
    setState("idle");
    setPercent(null);
    setError(null);
  };
  /** Compatibilidad: "uploading" mientras sube. */
  const progress = state;
  return { upload, cancel, reset, state, progress, percent, error };
}
