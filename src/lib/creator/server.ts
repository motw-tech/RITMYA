import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage, reportError } from "@/lib/db";
import { sniffFormat, UPLOAD_FORMATS } from "@/lib/upload-rules";
import { hitLimit, underLimit, type Limit } from "@/lib/rate-limit";
import type { ReviewStatus } from "@/lib/database.types";

/**
 * Utilidades de servidor de las acciones del creador: permisos según el estado del perfil (#29), errores en español
 * (#125), comprobación de archivos subidos (#104), límites de uso (#39, #101) y avisos en segundo plano (#101).
 */

/* ---------- Estado del perfil ---------- */

export type CreatorAction = "campaigns" | "profile" | "link" | "payout";

/** Lee el estado de revisión con la service role (no depende de la RLS ni de la sesión). */
export async function creatorReview(userId: string): Promise<{ review_status: ReviewStatus; rejected_final: boolean; review_note: string | null } | null> {
  const { data, error } = await createAdminClient().from("creators").select("review_status, rejected_final, review_note").eq("user_id", userId).maybeSingle();
  if (error) reportError("creatorReview", error, { userId });
  return data ?? null;
}

export const SUSPENDED_TEXT = "Tu perfil está suspendido: no puedes proponer, aceptar ni subir vídeos. Escríbenos desde Ayuda.";
export const REJECTED_TEXT = "Tu solicitud no ha sido aprobada, así que no puedes cambiar ni reenviar tu perfil. Si crees que es un error, escríbenos desde Ayuda.";

/** Rechazo definitivo (D1-1): review_status = rejected con rejected_final. Sin él, «rejected» son cambios pedidos. */
export const isRejectedFinal = (c: { review_status: string; rejected_final?: boolean | null } | null | undefined) => c?.review_status === "rejected" && !!c.rejected_final;

/**
 * ¿Puede el creador hacer esto? Devuelve el motivo si no.
 * - campaigns (proponer, aceptar contraofertas, subir vídeos): perfil aprobado.
 * - profile y link (editar el perfil, vincular cuentas): cualquier estado salvo suspendido o rechazado definitivamente.
 * - payout (pedir el cobro del saldo ya generado y subir la factura): también suspendido; ese dinero es suyo.
 */
export async function creatorCannot(userId: string, action: CreatorAction): Promise<string | null> {
  const c = await creatorReview(userId);
  if (!c) return "No encontramos tu ficha de creador. Escríbenos desde Ayuda.";
  if (action === "payout") return null;
  if (c.review_status === "suspended") return SUSPENDED_TEXT;
  if (isRejectedFinal(c) && (action === "profile" || action === "link")) return REJECTED_TEXT;
  if (action === "campaigns" && c.review_status !== "approved") return "Tu perfil tiene que estar aprobado para participar en campañas.";
  return null;
}

/* ---------- Errores ---------- */

type AnyError = { code?: string; message?: string; statusCode?: string | number; status?: number; name?: string } | null | undefined;

/**
 * Mensaje en español para el creador a partir de un error de Postgres/PostgREST o de Storage. El original queda
 * en los logs del servidor (#125). Los errores lanzados por las funciones RPC (P0001) ya vienen en español.
 */
export function toUserError(error: unknown, context: string, fallback = "No se ha podido completar. Inténtalo de nuevo."): string {
  const e = error as AnyError;
  if (!e) return fallback;
  const status = Number(e.statusCode ?? e.status ?? 0);
  if (e.name === "StorageError" || e.name === "StorageApiError" || (status && !e.code)) {
    reportError(`storage: ${context}`, error);
    if (status === 413 || /size|too large/i.test(e.message ?? "")) return "El archivo pesa demasiado.";
    if (/mime|type/i.test(e.message ?? "")) return "Ese tipo de archivo no se admite.";
    if (status === 403 || status === 401) return "No tienes permiso para subir ese archivo (o has llegado al máximo de archivos).";
    if (status === 409) return "Ese archivo ya existe. Vuelve a intentarlo.";
    if (status === 404) return "No encontramos el archivo. Vuelve a subirlo.";
    return fallback;
  }
  if (e.code === "P0001") return e.message ?? fallback;
  if (e.code === "PGRST116") return "No lo encontramos. Recarga la página.";
  if (e.code !== "23505" && e.code !== "23503" && e.code !== "23514" && e.code !== "42501") reportError(context, error);
  return dbErrorMessage(e as { code?: string; message: string }, fallback);
}

/* ---------- Archivos subidos (#104) ---------- */

export type UploadKind = "video" | "stats" | "invoice" | "avatar";

const UPLOAD_RULES: Record<UploadKind, { bucket: "privado" | "media"; folder: (uid: string) => string; mime: RegExp; maxMb: number; text: string }> = {
  video: { bucket: "privado", folder: (u) => `${u}/videos/`, mime: /^video\/(mp4|quicktime|webm)$/, maxMb: 200, text: "un vídeo mp4, mov o webm" },
  stats: { bucket: "privado", folder: (u) => `${u}/stats/`, mime: /^video\/(mp4|quicktime|webm)$/, maxMb: 200, text: "una grabación de pantalla en mp4, mov o webm" },
  invoice: { bucket: "privado", folder: (u) => `${u}/facturas/`, mime: /^(application\/pdf|image\/(jpeg|png))$/, maxMb: 20, text: "un PDF, JPG o PNG" },
  avatar: { bucket: "media", folder: (u) => `avatars/${u}/`, mime: /^image\/(jpeg|png|webp|gif)$/, maxMb: 5, text: "una imagen jpg, png, webp o gif" },
};

export const uploadFolder = (kind: UploadKind, userId: string) => UPLOAD_RULES[kind].folder(userId);

/**
 * Comprueba en Storage que el archivo existe, está en la carpeta del creador y tiene el tipo y tamaño de su uso.
 * Si no cumple, lo borra. Devuelve el motivo o null si está bien.
 */
export async function verifyUpload(kind: UploadKind, userId: string, path: string): Promise<string | null> {
  const r = UPLOAD_RULES[kind];
  const folder = r.folder(userId);
  if (!ownPath(kind, userId, path)) return "Ruta no permitida.";
  const name = path.slice(folder.length);
  const bucket = createAdminClient().storage.from(r.bucket);
  const { data, error } = await bucket.list(folder.replace(/\/$/, ""), { search: name, limit: 5 });
  if (error) {
    reportError("verifyUpload", error, { path });
    return "No hemos podido comprobar el archivo. Vuelve a intentarlo.";
  }
  const obj = data?.find((o) => o.name === name);
  if (!obj) return "No encontramos el archivo. Vuelve a subirlo.";
  const meta = (obj.metadata ?? {}) as { mimetype?: string; size?: number };
  let problem = !meta.mimetype || !r.mime.test(meta.mimetype) ? `Tiene que ser ${r.text}.` : (meta.size ?? 0) > r.maxMb * 1024 * 1024 ? `El archivo pesa más de ${r.maxMb} MB.` : null;
  // SEC-06: el contenido tiene que ser de verdad de ese formato (un .pdf que no es un PDF se rechaza).
  if (!problem) {
    const head = await firstBytes(r.bucket, path);
    if (!head) return "No hemos podido comprobar el archivo. Vuelve a intentarlo.";
    const format = sniffFormat(head);
    if (!format || !UPLOAD_FORMATS[kind].includes(format)) problem = `El archivo no es ${r.text} de verdad (por dentro es de otro tipo). Expórtalo de nuevo y vuelve a subirlo.`;
  }
  if (problem) await removeUpload(kind, userId, path);
  return problem;
}

/** Primeros bytes de un archivo de Storage (con un enlace firmado y Range, sin descargarlo entero). */
async function firstBytes(bucket: "privado" | "media", path: string): Promise<Uint8Array | null> {
  const { data, error } = await createAdminClient().storage.from(bucket).createSignedUrl(path, 60);
  if (error || !data?.signedUrl) {
    reportError("verifyUpload: enlace", error, { path });
    return null;
  }
  try {
    const res = await fetch(data.signedUrl, { headers: { Range: "bytes=0-31" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    // Se lee solo el principio aunque el servidor ignore el Range (un vídeo de 200 MB no se descarga).
    const reader = res.body.getReader();
    const out = new Uint8Array(32);
    let got = 0;
    while (got < out.length) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      out.set(value.subarray(0, out.length - got), got);
      got += Math.min(value.length, out.length - got);
    }
    await reader.cancel().catch(() => {});
    return out.subarray(0, got);
  } catch (e) {
    reportError("verifyUpload: leer el principio", e, { path });
    return null;
  }
}

/** ¿Es una ruta de la carpeta del creador para ese uso? */
const ownPath = (kind: UploadKind, userId: string, path: string) => {
  const folder = UPLOAD_RULES[kind].folder(userId);
  return path.startsWith(folder) && !path.includes("..") && !path.slice(folder.length).includes("/");
};

/** Borra un archivo subido que no ha llegado a usarse (la acción falló después de subirlo). Solo de su carpeta. */
export async function removeUpload(kind: UploadKind, userId: string, path: string | null | undefined) {
  if (!path || !ownPath(kind, userId, path)) return;
  const admin = createAdminClient();
  // Nunca se borra un archivo que ya justifica algo (un vídeo o borrador enviado, una factura o una grabación registrada).
  const used =
    kind === "video"
      ? await admin.from("campaign_videos").select("id").eq("file_path", path).limit(1)
      : kind === "invoice"
        ? await admin.from("payouts").select("id").eq("invoice_path", path).limit(1)
        : kind === "stats"
          ? await admin.from("stats_uploads").select("id").eq("video_path", path).limit(1)
          : await admin.from("creators").select("user_id").like("avatar_url", `%/${path}`).limit(1);
  if (used.error || used.data?.length) return;
  // Un vídeo también puede ser el borrador de una colaboración ya enviado (collab_steps): tampoco se borra.
  if (kind === "video") {
    const draft = await admin.from("collab_steps").select("id").eq("file_path", path).limit(1);
    if (draft.error || draft.data?.length) return;
  }
  const { error } = await admin.storage.from(UPLOAD_RULES[kind].bucket).remove([path]);
  if (error) reportError("removeUpload", error, { path });
}

/* ---------- Límites de uso (#39, #101) ---------- */

export const CREATOR_LIMITS = {
  /** Verificar la vinculación (cada intento puede lanzar un run de Apify). */
  verify: { max: 1, window: 60 },
  verifyDay: { max: 20, window: 86400 },
  /** Medir perfiles en el onboarding. */
  measureDay: { max: 5, window: 86400 },
  /** Aviso al equipo para revisar una vinculación a mano: uno por cuenta y día. */
  linkMail: { max: 1, window: 86400 },
  /** Mensajes a Ayuda. */
  help: { max: 5, window: 3600 },
  /** Correos al artista por propuestas de la misma campaña. */
  proposalMail: { max: 1, window: 600 },
  /** Correos al artista por vídeos de la misma campaña. */
  videoMail: { max: 1, window: 600 },
  /** Propuestas y cambios de precio. */
  proposals: { max: 20, window: 3600 },
} as const satisfies Record<string, Limit>;

/** Suma un uso y dice si está permitido. */
export const allowed = (scope: keyof typeof CREATOR_LIMITS, id: string) => hitLimit(`creator:${scope}:${id}`, CREATOR_LIMITS[scope]);

/**
 * Lecturas de perfil: se mira antes si queda margen y el intento se suma después, salvo que la lectura falle por
 * nuestra parte (el medidor sin créditos o caído). Así un corte del medidor no deja sin lecturas a los creadores que
 * reintentan (17/12/2026: los 402 de Chartex gastaron las 5 lecturas del día de varios creadores).
 */
export const measureRoom = (id: string) => underLimit(`creator:measureDay:${id}`, CREATOR_LIMITS.measureDay);
export const countMeasure = (id: string) => hitLimit(`creator:measureDay:${id}`, CREATOR_LIMITS.measureDay);

/* ---------- Avisos en segundo plano (#101) ---------- */

/**
 * Nombre del creador en los avisos a la organización: su nombre de creador (el que ve el artista en las propuestas),
 * si no el del perfil y si no «Un creador» (mismo criterio que campaign-flow.ts).
 */
export async function creatorDisplayName(userId: string, fallback?: string | null): Promise<string> {
  const { data, error } = await createAdminClient().from("creators").select("display_name").eq("user_id", userId).maybeSingle();
  if (error) reportError("creatorDisplayName", error, { userId });
  return data?.display_name?.trim() || fallback?.trim() || "Un creador";
}

/** Ejecuta el envío de correos después de responder al creador (la acción no espera a Resend). */
export function notifyLater(context: string, task: () => Promise<unknown>) {
  after(async () => {
    try {
      await task();
    } catch (e) {
      reportError(`aviso no enviado: ${context}`, e);
    }
  });
}
