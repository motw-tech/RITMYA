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
  if (v.status === "submitted") return { label: "Vídeo en revisión", tone: "bg-warn/15 text-warn" };
  if (v.status !== "approved") return { label: "", tone: "" };
  const st = PUBLICATION_STATUS[(v.publication_status ?? "pending") as PublicationStatus] ?? PUBLICATION_STATUS.pending;
  return { label: st.label, tone: st.tone };
}

/**
 * Enlace del vídeo para revisarlo antes de aprobarlo. Desde el 07/11/2026 no hay borradores: el creador manda el enlace
 * de su vídeo publicado y se guarda como publicación (published_url), no en video_url. Ya aprobado, el enlace lo enseña
 * el panel de la publicación.
 */
export function reviewLink(v: { status: string; video_url?: string | null; published_url?: string | null }): string | null {
  if (v.video_url) return v.video_url;
  return v.status === "approved" || v.status === "cancelled" ? null : v.published_url ?? null;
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
  /** Solo lo que el creador tiene que corregir (sin las notas de «lo revisamos a mano»): para su aviso de «failed». */
  fix: string[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Compara la publicación con lo que pide la campaña. Las dudas (datos que la red no da) van a revisión manual. */
export function checkPublication(post: PostStats, ctx: PublicationContext): PublicationVerdict {
  const notes: string[] = [];
  const fix: string[] = [];
  /** Algo que el creador puede corregir: va a las notas y a su aviso. */
  const mustFix = (note: string) => {
    notes.push(note);
    fix.push(note);
  };
  const checks: Record<CheckKey, CheckState> = { found: "ok", owner: "unknown", sound: "n/a", hashtags: "n/a", window: "unknown" };
  if (!post.found) {
    checks.found = "fail";
    const note = "No encontramos el vídeo: comprueba que el enlace es correcto y que el vídeo es público.";
    return { checks, verdict: "failed", notes: [note], fix: [note] };
  }

  // Cuenta: el usuario de la publicación tiene que ser una cuenta vinculada del creador en esa red.
  const handle = post.handle?.replace(/^@/, "").toLowerCase() ?? null;
  if (!ctx.linkedHandles.length) {
    checks.owner = "fail";
    mustFix(`Vincula tu cuenta de ${ctx.platform === "tiktok" ? "TikTok" : ctx.platform === "instagram" ? "Instagram" : "YouTube"} en Cuentas vinculadas: solo cuentan los vídeos publicados desde ella.`);
  } else if (handle) {
    checks.owner = ctx.linkedHandles.includes(handle) ? "ok" : "fail";
    if (checks.owner === "fail") mustFix(`El vídeo está publicado desde @${handle}, que no es tu cuenta vinculada (@${ctx.linkedHandles.join(", @")}).`);
  } else notes.push("La red no indica desde qué cuenta se publicó: lo revisamos a mano.");

  // Hashtags y/o menciones obligatorias (las menciones se guardan con @).
  if (ctx.requiredHashtags.length) {
    const required = ctx.requiredHashtags.filter((t) => !t.startsWith("@"));
    const mentions = ctx.requiredHashtags.filter((t) => t.startsWith("@")).map((t) => t.slice(1).toLowerCase());
    const have = new Set([...(post.hashtags ?? []).map(normalizeTag), ...[...(post.caption ?? "").matchAll(/#([\p{L}\p{N}_]+)/gu)].map((m) => normalizeTag(m[1]))]);
    const mentioned = new Set([...(post.caption ?? "").matchAll(/@([A-Za-z0-9._]+)/g)].map((m) => m[1].replace(/\.+$/, "").toLowerCase()));
    const missing = [
      ...required.map(normalizeTag).filter((t) => t && !have.has(t)).map((t) => `#${t}`),
      ...mentions.filter((m) => !mentioned.has(m)).map((m) => `@${m}`),
    ];
    const what = mentions.length ? (required.length ? "los hashtags y menciones" : "las menciones") : "los hashtags";
    if (post.caption == null && (mentions.length || !(post.hashtags ?? []).length)) {
      checks.hashtags = "unknown";
      notes.push(`No hemos podido leer el texto de la publicación para comprobar ${what}.`);
    } else {
      checks.hashtags = missing.length ? "fail" : "ok";
      if (missing.length) mustFix(`Falta${missing.length === 1 ? "" : "n"} ${missing.length === 1 ? (missing[0].startsWith("@") ? "la mención" : "el hashtag") : what}: ${missing.join(" ")}. Edita la publicación y añádel${missing.length === 1 ? (missing[0].startsWith("@") ? "a" : "o") : "os"}.`);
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
  return { checks, verdict: fixable ? "failed" : allOk ? "verified" : "review", notes, fix };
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

/**
 * ¿La decisión se ha quedado vieja? verify_publication falla con estas pistas cuando el enlace o el estado ya no son
 * los que vio quien decide (G1): otra persona decidió antes o el creador pegó otro enlace.
 */
export const staleDecision = (e: { hint?: string | null } | null | undefined) => e?.hint === "link_changed" || e?.hint === "status_changed";

/**
 * Lotes de Apify en el orden de prioridad de la lista (G2): enlaces de la misma red juntos, hasta `batch` por lote; los
 * cortos sin id, de uno en uno (si no, no se pueden emparejar con lo que devuelve la red). Cada lote ocupa el puesto de
 * su primer enlace, así lo más urgente (bonus en juego, diarios) se lee primero aunque se acabe el tiempo.
 */
export function priorityBatches<T extends { link: { platform: unknown; externalId: string | null } }>(items: T[], batch: number): { platform: T["link"]["platform"]; items: T[] }[] {
  type P = T["link"]["platform"];
  const out: { platform: P; items: T[] }[] = [];
  const open = new Map<P, { platform: P; items: T[] }>();
  for (const x of items) {
    if (!x.link.externalId) {
      out.push({ platform: x.link.platform, items: [x] });
      continue;
    }
    let cur = open.get(x.link.platform);
    if (!cur) {
      cur = { platform: x.link.platform, items: [] };
      out.push(cur);
      open.set(x.link.platform, cur);
    }
    cur.items.push(x);
    if (cur.items.length >= Math.max(1, batch)) open.delete(x.link.platform);
  }
  return out;
}

/** Aviso al creador de que su vídeo se ha marcado como retirado de la red (G6, G7). Importes ya formateados. */
export function removedNoticeText(o: { campaign: string; paymentDropped?: string | null; bonusInPlay?: boolean }): string {
  return [
    `Hemos dejado de encontrar tu vídeo publicado en «${o.campaign}» (puede que se haya borrado, archivado o puesto en privado), así que lo hemos marcado como retirado de la red.`,
    o.paymentDropped ? `El pago de ${o.paymentDropped} que esperaba saldo de la organización ya no se hará.` : "",
    o.bonusInPlay ? "El bonus que tenía en juego se pierde." : "",
    "Si es un error y el vídeo sigue publicado, escríbenos desde Ayuda y lo revisamos.",
  ]
    .filter(Boolean)
    .join(" ");
}
