"use client";
import { useEffect, useRef, useState } from "react";
import type { createClient } from "@/lib/supabase/client";
import { supabasePublicEnv } from "@/lib/env-public";
import { extensionError, privateFolder, quotaErrorText, quotaFull, storagePath, uploadErrorText } from "@/lib/upload-rules";

export { storagePath, uploadErrorText } from "@/lib/upload-rules";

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
    // Cancelada durante la espera de un reintento: el evento «abort» ya pasó y no volvería a saltar.
    if (signal.aborted) return reject(new DOMException("Cancelado", "AbortError"));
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

type Supa = ReturnType<typeof createClient>;
/** El cliente de Supabase se carga al subir, no con la página (revisión de la app, 11/12/2026): pesa y solo hace falta aquí. */
const loadClient = (): Promise<Supa> => import("@/lib/supabase/client").then((m) => m.createClient());

/** Cabeceras con el token de la sesión; con refresh = true se renueva antes (token caducado en una subida larga). */
async function authHeaders(supabase: Supa, anonKey: string, refresh = false): Promise<Record<string, string>> {
  const { data } = refresh ? await supabase.auth.refreshSession() : await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new UploadError(401, "sin sesión");
  return { Authorization: `Bearer ${token}`, apikey: anonKey, "Tus-Resumable": "1.0.0" };
}

const isAuthError = (status: number) => status === 401 || status === 403;

async function tusUpload(bucket: string, prefix: string, file: File, onProgress: (pct: number) => void, signal: AbortSignal): Promise<string> {
  const supabase = await loadClient();
  const { url: base, anonKey } = supabasePublicEnv();
  let headers = await authHeaders(supabase, anonKey);
  const key = resumeKey(bucket, prefix, file);
  const head = async (url: string) => {
    let r = await fetch(url, { method: "HEAD", headers, signal }).catch(() => null);
    // Token caducado: se renueva la sesión y se repite una vez (#auditoría I4).
    if (r && isAuthError(r.status)) {
      headers = await authHeaders(supabase, anonKey, true);
      r = await fetch(url, { method: "HEAD", headers, signal }).catch(() => null);
    }
    return r;
  };

  // ¿Hay una subida a medias del mismo archivo? Se continúa desde donde se quedó.
  let saved = readStore(key);
  let offset = 0;
  if (saved) {
    const h = await head(saved.url);
    if (h?.ok && h.headers.get("Upload-Offset")) offset = Number(h.headers.get("Upload-Offset"));
    else saved = null;
  }
  if (!saved) {
    const path = storagePath(prefix, file.name);
    const create = () =>
      fetch(`${base}/storage/v1/upload/resumable`, {
        method: "POST",
        signal,
        headers: {
          ...headers,
          "Upload-Length": String(file.size),
          "Upload-Metadata": `bucketName ${b64(bucket)},objectName ${b64(path)},contentType ${b64(file.type)},cacheControl ${b64("3600")}`,
          "x-upsert": "false",
        },
      });
    let res = await create();
    if (res.status === 401) {
      headers = await authHeaders(supabase, anonKey, true);
      res = await create();
    }
    const location = res.headers.get("Location");
    if (res.status !== 201 || !location) throw new UploadError(res.status, await res.text().catch(() => ""));
    saved = { url: new URL(location, base).toString(), path };
    writeStore(key, saved);
  }

  let retries = 0;
  let refreshed = false;
  while (offset < file.size) {
    signal.throwIfAborted();
    const blob = file.slice(offset, offset + CHUNK);
    try {
      offset = await patchChunk(saved.url, headers, offset, blob, (n) => onProgress(Math.min(99, Math.round(((offset + n) / file.size) * 100))), signal);
      retries = 0;
      refreshed = false;
      onProgress(Math.min(99, Math.round((offset / file.size) * 100)));
    } catch (e) {
      if (signal.aborted || !(e instanceof UploadError)) throw e;
      if (isAuthError(e.status)) {
        // Token caducado a mitad de la subida: se renueva la sesión y se reintenta una vez desde lo que tenga el servidor.
        if (refreshed) throw e;
        refreshed = true;
        headers = await authHeaders(supabase, anonKey, true);
        const h = await fetch(saved.url, { method: "HEAD", headers, signal }).catch(() => null);
        if (h?.ok) offset = Number(h.headers.get("Upload-Offset") ?? offset);
        continue;
      }
      if ((e.status !== 0 && e.status < 500) || retries >= 5) throw e;
      // Corte de red o error temporal: espera y pregunta al servidor cuánto tiene antes de seguir.
      retries++;
      await new Promise((r) => setTimeout(r, [1000, 3000, 5000, 10000, 20000][retries - 1]));
      signal.throwIfAborted();
      const h = await fetch(saved.url, { method: "HEAD", headers, signal }).catch(() => null);
      if (h?.ok) offset = Number(h.headers.get("Upload-Offset") ?? offset);
    }
  }
  writeStore(key, null);
  return saved.path;
}

/**
 * ¿El 403 de la subida es por la cuota? Lo comprueba listando la carpeta del creador (la RLS le deja leer lo suyo)
 * con los mismos límites que la política de Storage.
 */
async function isQuotaFull(supabase: Supa, bucket: string, prefix: string): Promise<string | null> {
  const folder = bucket === "privado" ? privateFolder(prefix) : null;
  if (!folder) return null;
  let files = 0;
  let bytes = 0;
  for (let offset = 0; offset < 10000; offset += 1000) {
    const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error || !data) return null;
    for (const o of data) {
      if (!o.id) continue; // subcarpetas
      files++;
      bytes += Number((o.metadata as { size?: number } | null)?.size ?? 0);
    }
    if (data.length < 1000) break;
  }
  return quotaFull(folder, files, bytes) ? folder : null;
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
    // La política de Storage exige la extensión de cada carpeta: sin esto, un .m4v o un PDF sin extensión daban un 403
    // que parecía de permisos.
    const badExt = bucket === "privado" ? extensionError(prefix, file.name) : null;
    if (badExt) {
      setError(badExt);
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
    let supabase: Supa | null = null;
    try {
      supabase = await loadClient();
      let path: string;
      if (file.size > CHUNK) {
        path = await tusUpload(bucket, prefix, file, setPercent, ctrl.signal);
      } else {
        path = storagePath(prefix, file.name);
        const { error: e } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false });
        if (e) throw new UploadError(Number((e as { statusCode?: string }).statusCode ?? 0), e.message);
        // La subida directa (hasta 6 MB) no se puede interrumpir: si se canceló mientras, se borra y cuenta como cancelada
        // (antes «Cancelar» no hacía nada y quien llamaba seguía, p. ej. adjuntando la factura).
        if (ctrl.signal.aborted) {
          await supabase.storage.from(bucket).remove([path]).catch(() => {});
          throw new DOMException("Cancelado", "AbortError");
        }
      }
      setPercent(100);
      setState("done");
      const publicUrl = bucket === "media" ? supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl : null;
      return { path, publicUrl };
    } catch (e) {
      setState("error");
      setPercent(null);
      if (e instanceof DOMException && e.name === "AbortError") setError("Subida cancelada.");
      else {
        const status = e instanceof UploadError ? e.status : null;
        const message = e instanceof Error ? e.message : "";
        const full = supabase && (status === 403 || /security|policy/i.test(message)) ? await isQuotaFull(supabase, bucket, prefix).catch(() => null) : null;
        setError(full ? quotaErrorText(full) : uploadErrorText(status, message));
      }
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
