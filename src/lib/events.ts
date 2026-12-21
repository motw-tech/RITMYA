/**
 * Eventos y conciertos (puras, sin servidor): límites de los campos, formulario, fechas en hora de Madrid, etiquetas y
 * reglas de estado. Un evento se presenta como una campaña con sus requisitos (p. ej. «ser de Madrid» para grabar
 * con el artista); no se habla de pago (decisión del cliente, 06/11/2026). Las funciones SQL (event_apply, event_decide, event_withdraw, event_cancel, event_close en
 * supabase/migrations/20261105190300_eventos.sql) son la fuente de verdad; esto sirve para enseñar u ocultar acciones
 * y validar antes de llamarlas, con los mismos criterios. Cada regla devuelve null si se puede, o el motivo si no.
 */
import { z } from "zod";
import { madridOffsetMinutes } from "@/lib/dates";
import { normalizeUrl } from "@/lib/campaign-form";
import { parseEurInput } from "@/lib/money-input";
import type { EventApplicationStatus, EventKind, EventStatus } from "@/lib/database.types";

type No = string | null;

/** Mismos límites que los CHECK de la tabla events (y los maxLength del formulario). */
/**
 * Eventos visibles para organizaciones y creadores. Se lanzó sin ellos (reunión del 06/11/2026) y se abren con el audio
 * de Joan del 18/12/2026 (el artista crea el evento y Ritmya lo activa). EVENTS_ENABLED=false en el entorno los vuelve a
 * cerrar (menú, páginas y avisos). El admin los ve siempre.
 */
export const EVENTS_ENABLED = process.env.EVENTS_ENABLED !== "false";

export const EVENT_LIMITS = {
  title: 120,
  description: 5000,
  city: 80,
  venue: 160,
  requirements: 3000,
  image_url: 400,
  maxSpots: 1000,
  message: 500,
  reason: 500,
  reviewNote: 1000,
  /** Mensaje de la organización a sus creadores aceptados (#428). */
  orgMessage: 1500,
} as const;
/** Mensajes de la organización a los aceptados por evento y día (#428): para avisos, no para spam. */
export const MAX_EVENT_MESSAGES_PER_DAY = 5;
/** Descripción mínima para enviar a revisión (como el brief de una campaña). */
export const MIN_EVENT_DESCRIPTION = 20;
/** Motivo mínimo al cancelar y nota mínima al devolver (los ven creadores u organización). */
export const MIN_EVENT_REASON = 5;

export const EVENT_KINDS: { value: EventKind; label: string }[] = [
  { value: "listening_party", label: "Listening party" },
  { value: "concert", label: "Concierto" },
  { value: "recording", label: "Grabar con influencers" },
  { value: "other", label: "Otro tipo de evento" },
];

/** Contenido que busca el artista en el evento (audio de Joan, 18/12/2026). */
export const EVENT_CONTENT_TYPES = [
  { value: "reel", label: "Reel" },
  { value: "story", label: "Historia" },
  { value: "tiktok", label: "TikTok" },
] as const;
export type EventContentType = (typeof EVENT_CONTENT_TYPES)[number]["value"];
const CONTENT_VALUES = EVENT_CONTENT_TYPES.map((c) => c.value) as string[];
export const eventContentLabel = (v: string) => EVENT_CONTENT_TYPES.find((c) => c.value === v)?.label ?? v;
/** «Reel, Historia y TikTok». */
export function eventContentText(values: readonly string[] | null | undefined): string {
  const l = (values ?? []).map(eventContentLabel);
  return l.length <= 1 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}`;
}
/** Presupuesto del evento: de 1 € a 1.000.000 € (events_budget_check). */
export const EVENT_BUDGET_EUR = { min: 1, max: 1_000_000 } as const;
export const eventKindLabel = (k: string) => EVENT_KINDS.find((x) => x.value === k)?.label ?? "Evento";

export const EVENT_STATUS: Record<EventStatus, { label: string; tone: string; light: string; hint: string }> = {
  draft: { label: "Borrador", tone: "bg-white/10 text-white/70", light: "bg-border text-muted", hint: "Solo lo ve tu equipo. Envíalo a revisión cuando esté listo." },
  pending_review: { label: "En revisión", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn", hint: "Ritmya lo está revisando. Los creadores aún no lo ven." },
  published: { label: "Publicado", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok", hint: "Los creadores pueden verlo y apuntarse." },
  closed: { label: "Cerrado", tone: "bg-white/10 text-white/70", light: "bg-border text-muted", hint: "Ya no admite solicitudes." },
  cancelled: { label: "Cancelado", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger", hint: "Cancelado por la organización o por Ritmya." },
};
export const EVENT_STATUSES = Object.keys(EVENT_STATUS) as EventStatus[];

export const EVENT_APPLICATION_STATUS: Record<EventApplicationStatus, { label: string; tone: string }> = {
  pending: { label: "Pendiente", tone: "bg-warn/15 text-warn" },
  accepted: { label: "Aceptada", tone: "bg-ok/15 text-ok" },
  rejected: { label: "No seleccionada", tone: "bg-white/10 text-white/70" },
  withdrawn: { label: "Cancelada por el creador", tone: "bg-white/10 text-white/70" },
};


/* ---------- Fechas en hora de Madrid ---------- */

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** «2026-11-20T21:30» (hora de Madrid, de un <input type="datetime-local">) → instante ISO en UTC. Null si no vale. */
export function madridLocalToIso(local: string): string | null {
  const m = LOCAL_RE.exec(local.trim());
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const g = new Date(guess);
  if (g.getUTCFullYear() !== y || g.getUTCMonth() !== mo - 1 || g.getUTCDate() !== d || g.getUTCHours() !== h || g.getUTCMinutes() !== mi) return null;
  let t = guess - madridOffsetMinutes(g) * 60_000;
  // Cerca de un cambio de hora el desfase del instante resultante puede ser otro: se recalcula con él.
  t = guess - madridOffsetMinutes(new Date(t)) * 60_000;
  return new Date(t).toISOString();
}

const localParts = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Instante → «2026-11-20T21:30» en hora de Madrid (valor inicial de un datetime-local). */
export function isoToMadridLocal(value: string | Date | null | undefined): string {
  if (!value) return "";
  const p = Object.fromEntries(localParts.formatToParts(new Date(value)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

const longDate = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** «viernes, 20 de noviembre de 2026, 21:30» en hora de Madrid. */
export function formatEventDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  return longDate.format(new Date(value));
}

/* ---------- Formulario ---------- */

const text = (label: string, max: number) => z.string().trim().max(max, `${label}: máximo ${max} caracteres`);
const when = (label: string) =>
  z
    .string({ error: `${label}: indica fecha y hora` })
    .trim()
    .min(1, `${label}: indica fecha y hora`)
    .transform((v, ctx) => {
      const iso = madridLocalToIso(v);
      if (!iso) {
        ctx.addIssue({ code: "custom", message: `${label}: fecha y hora no válidas` });
        return z.NEVER;
      }
      return iso;
    });

export const eventSchema = z
  .object({
    title: text("Título", EVENT_LIMITS.title).min(2, "El evento necesita un título"),
    description: text("Descripción", EVENT_LIMITS.description).default(""),
    kind: z.enum(["listening_party", "concert", "recording", "other"], { error: "Elige el tipo de evento." }),
    // Checkboxes: la acción junta los valores marcados con comas.
    content_types: z.preprocess(
      (v) => (typeof v === "string" ? [...new Set(v.split(",").map((x) => x.trim()).filter(Boolean))] : []),
      z.array(z.string()).refine((a) => a.every((x) => CONTENT_VALUES.includes(x)), "Contenido: elige Reel, Historia o TikTok."),
    ),
    budget_eur: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : (parseEurInput(v as string) ?? Number.NaN)),
      z.number({ error: "Presupuesto: escribe un importe en euros" }).min(EVENT_BUDGET_EUR.min, `Presupuesto: mínimo ${EVENT_BUDGET_EUR.min} €`).max(EVENT_BUDGET_EUR.max, "Presupuesto: demasiado alto").optional(),
    ),
    city: text("Ciudad", EVENT_LIMITS.city).min(2, "Indica la ciudad"),
    venue: text("Lugar", EVENT_LIMITS.venue).min(2, "Indica el lugar"),
    starts_at: when("Fecha del evento"),
    apply_by: when("Fecha límite para apuntarse"),
    spots: z.coerce.number({ error: "Plazas: escribe un número" }).int("Plazas: sin decimales").min(1, "Plazas: mínimo 1").max(EVENT_LIMITS.maxSpots, `Plazas: máximo ${EVENT_LIMITS.maxSpots}`),
    requirements: text("Requisitos", EVENT_LIMITS.requirements).default(""),
    image_url: z.preprocess(normalizeUrl, z.string().max(EVENT_LIMITS.image_url, "Imagen: enlace demasiado largo").url("Imagen: enlace no válido").regex(/^https:\/\//i, "Imagen: el enlace tiene que empezar por https://").or(z.literal("")).optional()),
  })
  .refine((d) => d.apply_by <= d.starts_at, { message: "La fecha límite para apuntarse no puede ser posterior al evento.", path: ["apply_by"] });

export type EventInput = z.infer<typeof eventSchema>;

/** Columnas de la tabla events que salen del formulario. */
export function eventRow(d: EventInput) {
  return {
    title: d.title,
    description: d.description,
    kind: d.kind,
    content_types: d.content_types,
    budget_cents: d.budget_eur != null ? Math.round(d.budget_eur * 100) : null,
    city: d.city,
    venue: d.venue,
    starts_at: d.starts_at,
    apply_by: d.apply_by,
    spots: d.spots,
    requirements: d.requirements || null,
    image_url: d.image_url || null,
  };
}

/* ---------- Reglas ---------- */

type EventLike = { status: EventStatus; starts_at: string; apply_by: string; spots: number; description?: string | null };

/**
 * Para enviar el evento a Ritmya hace falta decir qué contenido se busca y el presupuesto (audio de Joan, 18/12/2026).
 * Solo al enviarlo: los eventos anteriores, sin estos datos, se siguen pudiendo publicar.
 */
export function eventBriefProblem(e: { content_types: readonly string[]; budget_cents: number | null }): No {
  if (!e.content_types.length) return "Elige qué contenido buscas: Reel, Historia o TikTok.";
  if (e.budget_cents == null) return "Indica tu presupuesto para el evento.";
  return null;
}

/** La organización edita antes de publicarse (borrador o en revisión); publicado, solo cancelar o cerrar. */
export function canEditEvent(status: EventStatus): No {
  if (status === "draft" || status === "pending_review") return null;
  if (status === "published") return "El evento ya está publicado: si tiene que cambiar algo, cancélalo o escríbenos.";
  return "El evento está cerrado.";
}

/** Enviar a revisión (y publicar): descripción mínima y fechas por venir. */
export function eventReadyProblem(e: Pick<EventLike, "starts_at" | "apply_by" | "description">, now = new Date()): No {
  if ((e.description ?? "").trim().length < MIN_EVENT_DESCRIPTION) return `Escribe la descripción para los creadores (mínimo ${MIN_EVENT_DESCRIPTION} caracteres): qué es, qué se hace y qué ganan.`;
  if (new Date(e.starts_at) <= now) return "La fecha del evento ya ha pasado.";
  if (new Date(e.apply_by) <= now) return "La fecha límite para apuntarse ya ha pasado.";
  return null;
}

export function canPublishEvent(e: EventLike, now = new Date()): No {
  if (e.status !== "pending_review") return "El evento no está en revisión.";
  return eventReadyProblem(e, now);
}

export function canCancelEvent(e: Pick<EventLike, "status" | "starts_at">, now = new Date()): No {
  if (e.status === "closed" || e.status === "cancelled") return "El evento ya está cerrado.";
  if (e.status === "published" && new Date(e.starts_at) <= now) return "El evento ya se ha celebrado: ciérralo en lugar de cancelarlo.";
  return null;
}

export function canCloseEvent(status: EventStatus): No {
  return status === "published" ? null : "Solo se cierra un evento publicado.";
}

export const spotsLeft = (spots: number, accepted: number) => Math.max(0, spots - accepted);

/** ¿Admite solicitudes? Publicado, antes de la fecha límite y con plazas libres (igual que event_apply). */
export function eventOpenForApplications(e: EventLike, accepted: number, now = new Date()): No {
  if (e.status !== "published") return e.status === "cancelled" ? "El evento está cancelado." : "Este evento no admite solicitudes ahora mismo.";
  if (new Date(e.apply_by) <= now || new Date(e.starts_at) <= now) return "Ya ha pasado la fecha límite para apuntarse.";
  if (accepted >= e.spots) return "Ya no quedan plazas.";
  return null;
}

/** El creador puede apuntarse (o volver a hacerlo tras cancelar su solicitud). */
export function canApplyToEvent(e: EventLike, accepted: number, mine: EventApplicationStatus | null, now = new Date()): No {
  if (mine === "pending" || mine === "accepted") return "Ya te has apuntado.";
  if (mine === "rejected") return "La organización ya respondió a tu solicitud.";
  return eventOpenForApplications(e, accepted, now);
}

/** Cancelar su solicitud: pendiente o aceptada, con el evento sin cancelar (B3) y antes de que empiece (igual que event_withdraw). */
export function canWithdrawFromEvent(mine: EventApplicationStatus | null, startsAt: string, now = new Date(), status?: EventLike["status"]): No {
  if (status === "cancelled") return "El evento está cancelado: no hace falta cancelar la plaza.";
  if (mine !== "pending" && mine !== "accepted") return "No tienes una solicitud activa en este evento.";
  if (new Date(startsAt) <= now) return "El evento ya ha empezado.";
  return null;
}

/** Aceptar o rechazar una solicitud pendiente (igual que event_decide): aceptar exige plaza libre. */
export function canDecideEventApplication(app: EventApplicationStatus, e: EventLike, accepted: number, accept: boolean, now = new Date()): No {
  if (app !== "pending") return "Esta solicitud ya está respondida.";
  if (e.status !== "published") return "El evento no está publicado.";
  if (new Date(e.starts_at) <= now) return "El evento ya ha empezado.";
  if (accept && accepted >= e.spots) return `Ya no quedan plazas: el evento tiene ${e.spots} y están todas ocupadas.`;
  return null;
}

/** Quitar a un creador ya aceptado (#428): solo aceptados y antes de que empiece un evento publicado o cerrado. */
export function canRemoveAcceptedFromEvent(app: EventApplicationStatus, e: Pick<EventLike, "status" | "starts_at">, now = new Date()): No {
  if (app !== "accepted") return "Solo se puede quitar a un creador aceptado.";
  if (e.status !== "published" && e.status !== "closed") return "El evento no está publicado.";
  if (new Date(e.starts_at) <= now) return "El evento ya ha empezado.";
  return null;
}

/** Escribir a los aceptados (#428): evento publicado o cerrado, con alguien aceptado y no más de un día después. */
export function canMessageEventAccepted(e: Pick<EventLike, "status" | "starts_at">, accepted: number, now = new Date()): No {
  if (e.status !== "published" && e.status !== "closed") return "El evento no está publicado.";
  if (!accepted) return "Todavía no has aceptado a nadie.";
  if (new Date(e.starts_at).getTime() + 24 * 3600 * 1000 <= now.getTime()) return "El evento ya se celebró.";
  return null;
}

/** Para el creador, «Publicado» (término interno) es «Abierto»: se puede apuntar (#439). */
export function creatorEventPhase(e: Pick<EventLike, "status" | "starts_at" | "apply_by">, now = new Date()): { label: string; tone: string } {
  const p = eventPhase(e, now);
  return e.status === "published" && p.label === EVENT_STATUS.published.label ? { ...p, label: "Abierto" } : p;
}

/** Etiqueta para un evento publicado según el momento: celebrado, inscripciones cerradas o el estado. */
export function eventPhase(e: Pick<EventLike, "status" | "starts_at" | "apply_by">, now = new Date()): { label: string; tone: string } {
  if (e.status === "published") {
    if (new Date(e.starts_at) <= now) return { label: "Celebrado", tone: "bg-white/10 text-white/70" };
    if (new Date(e.apply_by) <= now) return { label: "Inscripciones cerradas", tone: "bg-white/10 text-white/75" };
  }
  return EVENT_STATUS[e.status];
}
