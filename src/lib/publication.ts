/**
 * Flujo de borrador → publicación → verificación (#291): estados, textos y comprobación del enlace publicado.
 * Sin dependencias de servidor (lo usan las páginas, la verificación automática y los tests).
 */
import { normalizeTag, type VideoPlatform } from "@/lib/video-links";

export type PublicationStatus = "pending" | "submitted" | "verified" | "failed" | "removed";

/** Única fuente de las etiquetas de publicación (#352): la usan la fila del vídeo, PublicationPanel y el creador. */
export const PUBLICATION_STATUS: Record<PublicationStatus, { label: string; tone: string; light: string }> = {
  pending: { label: "Aprobado · pendiente de publicar", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn" },
  submitted: { label: "Publicado · verificando", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand" },
  verified: { label: "Publicado y verificado", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok" },
  failed: { label: "Publicado · enlace no válido", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger" },
  removed: { label: "Retirado de la red", tone: "bg-white/10 text-white/60", light: "bg-border text-muted" },
};

/** Etapa visible de un vídeo para el artista y el creador: borrador, aprobado, publicado, verificado. */
export function videoStage(v: { status: string; publication_status: string | null }): { label: string; tone: string } {
  if (v.status === "submitted") return { label: "Borrador en revisión", tone: "bg-warn/15 text-warn" };
  if (v.status !== "approved") return { label: "", tone: "" };
  const st = PUBLICATION_STATUS[(v.publication_status ?? "pending") as PublicationStatus] ?? PUBLICATION_STATUS.pending;
  return { label: st.label, tone: st.tone };
}

/** Datos de una publicación leídos de la red (Apify). */
export interface PostStats {
  found: boolean;
  url?: string | null;
  externalId?: string | null;
  handle?: string | null;
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
  publishedAt?: Date | null;
  caption?: string | null;
  hashtags?: string[];
  musicId?: string | null;
  musicTitle?: string | null;
  raw?: unknown;
  /** La red devolvió un error puntual para este enlace (no se sabe si existe): ni verificado ni «no encontrado». */
  error?: string | null;
}

/**
 * Lectura diaria de un vídeo publicado (#307): «measured» (con views), «no_views» (la red lo devuelve pero sin
 * contador: sigue publicado, se deja para revisión manual), «not_found» (no aparece; dos seguidas = retirado) o
 * «error» (la red dio un error puntual para ese enlace: no se registra la medición y cuenta como error de la tarea).
 */
export type MeasureOutcome = "measured" | "no_views" | "not_found" | "error";
export function measureOutcome(p: Pick<PostStats, "found" | "views" | "error">): MeasureOutcome {
  if (!p.found && p.error) return "error";
  if (!p.found) return "not_found";
  return p.views == null ? "no_views" : "measured";
}

export type CheckState = "ok" | "fail" | "unknown" | "n/a";
export type CheckKey = "found" | "owner" | "sound" | "hashtags" | "window";

export const CHECK_LABEL: Record<CheckKey, string> = {
  found: "Vídeo público",
  owner: "De su cuenta vinculada",
  sound: "Con el sound de la campaña",
  hashtags: "Con los hashtags pedidos",
  window: "Publicado dentro del plazo",
};

export interface PublicationContext {
  platform: VideoPlatform;
  /** Usuarios de las cuentas VINCULADAS del creador en esa red (minúsculas, sin @). */
  linkedHandles: string[];
  requiredHashtags: string[];
  /** Id del sound de la campaña (TikTok: id de la canción; Instagram: id del audio) y título de la canción. */
  soundId: string | null;
  songTitle: string | null;
  approvedAt: Date;
  deadline: Date | null;
  graceHours: number;
}

export interface PublicationVerdict {
  checks: Record<CheckKey, CheckState>;
  /** verified = todo correcto; failed = no cumple algo que el creador puede corregir; review = revisión manual. */
  verdict: "verified" | "failed" | "review";
  notes: string[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Compara la publicación con lo que pide la campaña. Las dudas (datos que la red no da) van a revisión manual. */
export function checkPublication(post: PostStats, ctx: PublicationContext): PublicationVerdict {
  const notes: string[] = [];
  const checks: Record<CheckKey, CheckState> = { found: "ok", owner: "unknown", sound: "n/a", hashtags: "n/a", window: "unknown" };
  if (!post.found) {
    checks.found = "fail";
    return { checks, verdict: "failed", notes: ["No encontramos el vídeo: comprueba que el enlace es correcto y que el vídeo es público."] };
  }

  // Cuenta: el usuario de la publicación tiene que ser una cuenta vinculada del creador en esa red.
  const handle = post.handle?.replace(/^@/, "").toLowerCase() ?? null;
  if (!ctx.linkedHandles.length) {
    checks.owner = "fail";
    notes.push(`Vincula tu cuenta de ${ctx.platform === "tiktok" ? "TikTok" : ctx.platform === "instagram" ? "Instagram" : "YouTube"} en Cuentas vinculadas: solo cuentan los vídeos publicados desde ella.`);
  } else if (handle) {
    checks.owner = ctx.linkedHandles.includes(handle) ? "ok" : "fail";
    if (checks.owner === "fail") notes.push(`El vídeo está publicado desde @${handle}, que no es tu cuenta vinculada (@${ctx.linkedHandles.join(", @")}).`);
  } else notes.push("La red no indica desde qué cuenta se publicó: lo revisamos a mano.");

  // Hashtags obligatorios.
  if (ctx.requiredHashtags.length) {
    const have = new Set([...(post.hashtags ?? []).map(normalizeTag), ...[...(post.caption ?? "").matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => normalizeTag(m[1]))]);
    const missing = ctx.requiredHashtags.map(normalizeTag).filter((t) => t && !have.has(t));
    if (post.caption == null && !(post.hashtags ?? []).length) {
      checks.hashtags = "unknown";
      notes.push("No hemos podido leer el texto de la publicación para comprobar los hashtags.");
    } else {
      checks.hashtags = missing.length ? "fail" : "ok";
      if (missing.length) notes.push(`Faltan los hashtags: ${missing.map((t) => `#${t}`).join(" ")}. Edita la publicación y añádelos.`);
    }
  }

  // Sound de la campaña (si la campaña tiene uno).
  if (ctx.soundId || ctx.songTitle) {
    if (ctx.soundId && post.musicId) checks.sound = String(post.musicId) === ctx.soundId ? "ok" : "fail";
    else if (ctx.songTitle && post.musicTitle) checks.sound = norm(post.musicTitle).includes(norm(ctx.songTitle)) ? "ok" : "fail";
    else checks.sound = "unknown";
    if (checks.sound === "fail") notes.push(`El sonido del vídeo${post.musicTitle ? ` («${post.musicTitle}»)` : ""} no parece el de la campaña: lo revisamos a mano.`);
    if (checks.sound === "unknown" && ctx.platform !== "youtube") notes.push("No hemos podido leer el sonido del vídeo: lo revisamos a mano.");
  }

  // Fecha: después de aprobar el borrador y antes del plazo (con margen).
  if (post.publishedAt) {
    const early = post.publishedAt.getTime() < ctx.approvedAt.getTime() - 60 * 60 * 1000;
    const late = ctx.deadline != null && post.publishedAt.getTime() > ctx.deadline.getTime() + ctx.graceHours * 3600 * 1000;
    checks.window = early || late ? "fail" : "ok";
    if (early) notes.push("El vídeo se publicó antes de que aprobaran el borrador: lo revisamos a mano.");
    if (late) notes.push("El vídeo se publicó después del plazo: lo revisamos a mano.");
  }

  const fixable = checks.owner === "fail" || checks.hashtags === "fail";
  const allOk = (Object.values(checks) as CheckState[]).every((s) => s === "ok" || s === "n/a") || (ctx.platform === "youtube" && checks.sound === "unknown" && (["found", "owner", "hashtags", "window"] as CheckKey[]).every((k) => checks[k] === "ok" || checks[k] === "n/a"));
  return { checks, verdict: fixable ? "failed" : allOk ? "verified" : "review", notes };
}

/**
 * Usuarios válidos para la publicación (#328): si la propuesta guarda la cuenta con la que se aceptó, solo esa (y
 * mientras siga vinculada); si no (propuestas antiguas), cualquier cuenta vinculada de la red.
 */
export function campaignHandles(accounts: { handle: string; link_status: string }[], accountHandle: string | null): string[] {
  const linked = accounts.filter((a) => a.link_status === "linked").map((a) => a.handle.replace(/^@/, "").toLowerCase());
  if (!accountHandle) return linked;
  const want = accountHandle.replace(/^@/, "").toLowerCase();
  return linked.filter((h) => h === want);
}

/**
 * Aviso que toca tras una verificación automática (#326, #356). El creador recibe el resultado por email dentro de
 * la verificación; a la organización solo se le avisa cuando le toca revisar a mano.
 */
export function verifyNotice(result: "verified" | "failed" | "review" | "waiting" | "skipped" | "error"): "org_review" | null {
  return result === "review" ? "org_review" : null;
}

/** Clave del aviso de revisión: uno por enlace pegado (si el creador pega otro tras un rechazo, avisa otra vez). */
export const reviewNoticeKey = (videoId: string, submittedAt: string | null) => `pub-review:${videoId}:${submittedAt ?? "-"}`;
