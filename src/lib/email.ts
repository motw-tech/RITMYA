import "server-only";
import { siteUrl } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError, toJson } from "@/lib/db";
import { cache } from "react";
import { deliverableEmail } from "@/lib/notify-text";
import { pushToEmails, type PushMessage } from "@/lib/push/send";

/**
 * Envío de correos transaccionales con Resend (API REST, sin SDK).
 * Variables: RESEND_API_KEY (obligatoria para enviar) y EMAIL_FROM ("Ritmya <hola@ritmya.com>").
 * Sin clave no falla nada: se registra y se devuelve { skipped: true }.
 * Cada envío queda en `email_log` con su resultado (#172); los fallidos guardan una copia para reintentarlos.
 * La llamada a Resend tiene un timeout de 10 s: una acción del admin nunca se queda colgada esperando.
 */

const RESEND_TIMEOUT_MS = 10_000;
/** Remitente de pruebas de Resend: solo entrega al email del dueño de la cuenta de Resend (#173). */
export const RESEND_TEST_FROM = "Ritmya <onboarding@resend.dev>";
const from = () => process.env.EMAIL_FROM?.trim() || RESEND_TEST_FROM;

export interface Mail {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Nombre de la plantilla (para el registro de envíos). */
  template?: string;
  /** Remitente distinto del de la plataforma (captación: EMAIL_OUTREACH_FROM, con su propio subdominio). */
  from?: string;
  /** Cabeceras extra (List-Unsubscribe…). */
  headers?: Record<string, string>;
  /** Notificación push que acompaña al correo (a la app de la cuenta de cada destinatario, ver mailPush). */
  push?: PushMessage;
}

export interface MailResult {
  ok: boolean;
  skipped?: boolean;
  error?: string;
}

/** Contexto que se guarda con el envío (a quién se refiere: creador, organización, campaña…). */
export type MailContext = Record<string, string | number | boolean | null | undefined>;

async function logEmail(mail: Mail, r: MailResult & { id?: string }, context?: MailContext) {
  try {
    const { error } = await createAdminClient()
      .from("email_log")
      .insert({
        to_emails: Array.isArray(mail.to) ? mail.to : [mail.to],
        subject: mail.subject.slice(0, 300),
        template: mail.template ?? null,
        status: r.ok ? "sent" : r.skipped ? "skipped" : "failed",
        error: r.error?.slice(0, 500) ?? null,
        provider_id: r.id ?? null,
        context: context ? toJson(context) : null,
        payload: r.ok ? null : toJson({ subject: mail.subject, html: mail.html, text: mail.text, replyTo: mail.replyTo ?? null }),
      });
    if (error) reportError("email_log", error, { subject: mail.subject });
  } catch (e) {
    reportError("email_log", e);
  }
}

/**
 * Límite de Resend (2 peticiones por segundo por defecto): todos los envíos del proceso pasan por una cola, uno
 * detrás de otro y separados MIN_GAP_MS, aunque los lancen a la vez varios avisos (notifyOrg, mailCreator, after…).
 */
const MIN_GAP_MS = 550;
/** Reintentos ante un 429 de Resend (respetando Retry-After, con tope de espera). */
const MAX_429_RETRIES = 3;
const MAX_RETRY_WAIT_MS = 10_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let queue: Promise<unknown> = Promise.resolve();
let lastSentAt = 0;

/** Ejecuta `fn` en la cola de envíos (en serie y con espaciado). Exportada para los tests. */
export function throttled<T>(fn: () => Promise<T>, gapMs = MIN_GAP_MS): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastSentAt + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      lastSentAt = Date.now();
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Espera pedida por Resend en un 429: cabecera Retry-After (segundos o fecha); si no viene, 1 s, 2 s, 4 s… */
export function retryAfterMs(header: string | null, attempt: number, now = Date.now()): number {
  let ms = 1000 * 2 ** attempt;
  if (header) {
    const secs = Number(header);
    if (Number.isFinite(secs)) ms = secs * 1000;
    else {
      const at = Date.parse(header);
      if (!Number.isNaN(at)) ms = at - now;
    }
  }
  return Math.min(Math.max(ms, 500), MAX_RETRY_WAIT_MS);
}

function deliver(mail: Mail): Promise<MailResult & { id?: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) {
    console.warn("[email] RESEND_API_KEY no configurada; no se envía:", mail.subject, "→", mail.to);
    return Promise.resolve({ ok: false, skipped: true, error: "Falta RESEND_API_KEY" });
  }
  return throttled(() => deliverNow(mail, key));
}

async function deliverNow(mail: Mail, key: string): Promise<MailResult & { id?: string }> {
  try {
    let res: Response;
    for (let attempt = 0; ; attempt++) {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: mail.from ?? from(), to: Array.isArray(mail.to) ? mail.to : [mail.to], subject: mail.subject, html: mail.html, text: mail.text, reply_to: mail.replyTo, headers: mail.headers }),
        signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
      });
      if (res.status !== 429 || attempt >= MAX_429_RETRIES) break;
      await sleep(retryAfterMs(res.headers.get("retry-after"), attempt));
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      console.error("[email] Resend respondió", res.status, body);
      let detail = "";
      try {
        detail = (JSON.parse(body) as { message?: string }).message ?? "";
      } catch {
        /* cuerpo no JSON */
      }
      return { ok: false, error: `Resend ${res.status}${detail ? `: ${detail}` : ""}` };
    }
    const json = (await res.json().catch(() => ({}))) as { id?: string };
    return { ok: true, id: json.id };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    console.error("[email] error", e);
    return { ok: false, error: timeout ? "Resend no respondió en 10 s" : e instanceof Error ? e.message : "error" };
  }
}

/** Envía y registra el resultado. Nunca lanza. */
export async function sendEmail(mail: Mail, context?: MailContext): Promise<MailResult> {
  const r = await deliver(mail);
  await logEmail(mail, r, context);
  if (mail.push) await pushToEmails(Array.isArray(mail.to) ? mail.to : [mail.to], mail.push);
  return { ok: r.ok, skipped: r.skipped, error: r.error };
}

/** Varios correos, uno detrás de otro (límite de Resend, ver throttled): devuelve cuántos salieron. */
export async function sendEmails(mails: Mail[], context?: MailContext): Promise<{ sent: number; total: number; failed: number; skipped: number; errors: string[] }> {
  const results: MailResult[] = [];
  for (const m of mails) results.push(await sendEmail(m, context));
  return {
    sent: results.filter((r) => r.ok).length,
    total: results.length,
    failed: results.filter((r) => !r.ok && !r.skipped).length,
    skipped: results.filter((r) => r.skipped).length,
    errors: [...new Set(results.map((r) => r.error).filter((e): e is string => !!e))],
  };
}

/** Reintenta un envío fallido del registro (botón de la bandeja). */
export async function retryLoggedEmail(id: number): Promise<MailResult> {
  const admin = createAdminClient();
  const { data: row, error } = await admin.from("email_log").select("*").eq("id", id).maybeSingle();
  if (error || !row) return { ok: false, error: "No encontrado" };
  // Los de captación no se reenvían desde aquí: el reintento saldría sin su remitente ni la cabecera de baja, sin mirar
  // la lista de exclusión y además del que ya hace la propia captación (send/sendStep), que sí respeta las bajas.
  if (row.template === OUTREACH_TEMPLATE) return { ok: false, error: "Los correos de captación los reintenta la propia captación (respetando las bajas): no se reenvían desde aquí." };
  if (row.status !== "failed" || !row.payload) return { ok: false, error: "Ese correo no está pendiente de reintento." };
  // Se reclama el reintento antes de enviar (con el número de intentos que se ha leído): dos clics o dos admins a la vez
  // no mandan el mismo correo dos veces.
  const { data: claimed, error: claimError } = await admin
    .from("email_log")
    .update({ attempts: row.attempts + 1, last_attempt_at: new Date().toISOString() })
    .eq("id", id)
    .eq("status", "failed")
    .eq("attempts", row.attempts)
    .select("id");
  if (claimError) return { ok: false, error: "No se ha podido reintentar. Vuelve a probar." };
  if (!claimed?.length) return { ok: false, error: "Otra persona acaba de reintentar este correo." };
  const p = row.payload as { subject: string; html: string; text: string; replyTo?: string | null };
  const r = await deliver({ to: row.to_emails, subject: p.subject, html: p.html, text: p.text, replyTo: p.replyTo ?? undefined, template: row.template ?? undefined });
  const { error: upError } = await admin
    .from("email_log")
    .update({ status: r.ok ? "sent" : "failed", error: r.error?.slice(0, 500) ?? null, provider_id: r.id ?? row.provider_id, payload: r.ok ? null : row.payload })
    .eq("id", id);
  if (upError) reportError("email_log retry", upError, { id });
  return { ok: r.ok, skipped: r.skipped, error: r.error };
}

/**
 * ¿El aviso se puede dar por hecho? Enviado, o no enviado por falta de RESEND_API_KEY (reintentarlo no cambia nada).
 * Un fallo de Resend no: el aviso se reintenta (ver sendOnce en src/lib/cron/run.ts).
 */
export const mailDone = (r: MailResult) => r.ok || !!r.skipped;

/** Texto para el admin con el resultado de un envío. */
export function mailInfo(r: MailResult, to?: string | null): string {
  if (r.ok) return to ? `Correo enviado a ${to}.` : "Correo enviado.";
  if (r.skipped) return "Correo no enviado: falta RESEND_API_KEY.";
  return `Correo NO enviado${to ? ` a ${to}` : ""} (${r.error ?? "error"}). Queda en la bandeja para reintentarlo.`;
}

/** Texto para el admin con el resultado de varios envíos («Correo enviado a 2 de 3»). */
export function mailsInfo(r: { sent: number; total: number; skipped: number; errors: string[] }, who = "persona(s)"): string {
  if (!r.total) return `No hay ${who} a quien avisar.`;
  if (r.skipped === r.total) return "Correos no enviados: falta RESEND_API_KEY.";
  if (r.sent === r.total) return `Aviso enviado a ${r.sent} ${who}.`;
  return `Aviso enviado a ${r.sent} de ${r.total} ${who}${r.errors.length ? ` (${r.errors.join("; ")})` : ""}.`;
}

/** ¿El remitente sirve para enviar a cualquiera? (#173) */
export function emailFromStatus(): { ok: boolean; from: string; detail: string } {
  const f = process.env.EMAIL_FROM?.trim();
  if (!f) return { ok: false, from: RESEND_TEST_FROM, detail: "Falta EMAIL_FROM: se usa onboarding@resend.dev, que Resend solo entrega al dueño de la cuenta (los correos a creadores y organizaciones fallan con 403)." };
  if (/@resend\.dev\b/i.test(f)) return { ok: false, from: f, detail: `EMAIL_FROM usa el dominio de pruebas de Resend (${f}): solo llega al dueño de la cuenta. Pon un remitente de un dominio verificado.` };
  if (!/@[^\s@>]+\.[^\s@>]+/.test(f)) return { ok: false, from: f, detail: `EMAIL_FROM no tiene un email válido (${f}).` };
  return { ok: true, from: f, detail: `Remitente: ${f}` };
}

/* ---------- Plantilla base ---------- */

/** Escapa texto para HTML (contenido y atributos). */
export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
/** Deshace el escapado (para la versión en texto plano) (#266). */
const unesc = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
/** Solo enlaces http(s) en los botones; el resto se cambia por la web. */
const safeHref = (href: string) => (/^https?:\/\//i.test(href) ? href : siteUrl());

type Cta = { label: string; href: string };

/**
 * Aviso de confidencialidad y protección de datos al pie de todos los correos (10/11/2026). Los derechos se
 * ejercen como dice la política de privacidad (Web → Legal, con el titular y el email de contacto editables).
 * Igual en las plantillas de Supabase Auth (supabase/templates/*.html).
 */
export function legalNotice(site = siteUrl()): { confidentiality: string; privacy: string; privacyUrl: string } {
  return {
    confidentiality: "Confidencialidad: este mensaje y sus adjuntos son confidenciales y solo para su destinatario. Si te ha llegado por error, avísanos y bórralo, sin copiarlo ni reenviarlo.",
    privacy: "Protección de datos: Ritmya trata tus datos para gestionar tu relación con nosotros y responderte. Puedes ejercer tus derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad como se explica en nuestra política de privacidad:",
    privacyUrl: `${site}/legal#privacidad`,
  };
}

function layout(opts: { title: string; paragraphs: string[]; cta?: Cta; footer?: string }) {
  const brand = "#ff5a36";
  const legal = legalNotice();
  const body = opts.paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#2b3347">${p}</p>`).join("");
  const cta = opts.cta
    ? `<p style="margin:22px 0 6px"><a href="${esc(safeHref(opts.cta.href))}" style="display:inline-block;background:${brand};color:#fff;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;font-size:15px">${esc(opts.cta.label)}</a></p>`
    : "";
  return `<!doctype html><html lang="es"><body style="margin:0;background:#fbf8f3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:32px 20px">
    <p style="margin:0 0 22px;font-size:22px;font-weight:800;color:#14213d;letter-spacing:-.02em">ritmy<span style="color:${brand}">a</span></p>
    <div style="background:#fff;border:1px solid #e6e1d8;border-radius:14px;padding:26px 24px">
      <h1 style="margin:0 0 14px;font-size:22px;line-height:1.2;color:#14213d">${esc(opts.title)}</h1>
      ${body}${cta}
    </div>
    <p style="margin:18px 4px 0;font-size:12px;color:#5b6475">${opts.footer ?? `Ritmya · <a href="${esc(siteUrl())}" style="color:#5b6475">${esc(siteUrl().replace(/^https?:\/\//, ""))}</a>`}</p>
    <p style="margin:14px 4px 0;font-size:11px;line-height:1.5;color:#8a91a0">${esc(legal.confidentiality)}</p>
    <p style="margin:6px 4px 0;font-size:11px;line-height:1.5;color:#8a91a0">${esc(legal.privacy)} <a href="${esc(legal.privacyUrl)}" style="color:#8a91a0">${esc(legal.privacyUrl.replace(/^https?:\/\//, ""))}</a>.</p>
  </div></body></html>`;
}

/** Versión en texto plano: sin etiquetas y sin entidades HTML («5 € & bonus», no «5 € &amp; bonus») (#266). */
const plain = (title: string, paragraphs: string[], cta?: Cta) => {
  const legal = legalNotice();
  return [title, "", ...paragraphs.map((p) => unesc(p.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""))), cta ? `\n${cta.label}: ${safeHref(cta.href)}` : "", "", "Ritmya", "", "--", legal.confidentiality, `${legal.privacy} ${legal.privacyUrl}`].join("\n");
};

/**
 * Push de los correos que llevan al panel del creador (19/11/2026): el asunto, el primer párrafo sin el «Hola Ana,» y
 * la misma ruta del botón. Los de la organización no: ya les llega el push de su aviso del panel (org_notifications).
 */
export function mailPush(subject: string, ps: string[], cta?: Cta, site = siteUrl()): PushMessage | undefined {
  const base = `${site}/app/creador`;
  if (!cta || !(cta.href === base || cta.href.startsWith(`${base}/`) || cta.href.startsWith(`${base}?`))) return undefined;
  const first = unesc((ps[0] ?? "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
    .replace(/^Hola[^,]{0,60},\s*/, "")
    .trim();
  return { title: subject, body: first ? first[0].toUpperCase() + first.slice(1) : null, href: cta.href.slice(site.length) };
}

function build(template: string, to: string | string[], subject: string, title: string, ps: string[], cta?: Cta, replyTo?: string): Mail {
  return { to, subject, html: layout({ title, paragraphs: ps, cta }), text: plain(title, ps, cta), replyTo, template, push: mailPush(subject, ps, cta) };
}

/** «Hola Ana,» o «Hola,» si no hay nombre (nunca «Hola ,»). */
const hi = (name: string | null | undefined) => (name?.trim() ? `Hola ${esc(name.trim())},` : "Hola,");

/* ---------- Correos a creadores ---------- */

export function creatorSubmittedMail(to: string, name: string): Mail {
  const title = "Hemos recibido tu perfil";
  const ps = [`${hi(name)} tu perfil de creador ya está en revisión. Comprobamos que tu cuenta es real, que sales en tus vídeos y que tus cifras cuadran.`, "Normalmente tardamos menos de 24 horas en días laborables. Te avisamos por email en cuanto esté aprobado.", "Mientras tanto, vincula tus cuentas y sube tus estadísticas desde el panel: así vas más rápido."];
  return build("creator.submitted", to, title, title, ps, { label: "Ir a mi panel", href: `${siteUrl()}/app/creador` });
}

/** `payOn`: cuándo se abona el vídeo (getCampaignFlow().pay_on): al aprobar el borrador o al verificar la publicación. */
export function creatorApprovedMail(to: string, name: string, payOn: "approval" | "publication"): Mail {
  const title = "Tu perfil está aprobado";
  const when = payOn === "publication" ? "cuando comprobamos que tu vídeo está publicado como pide la campaña" : "cuando la organización aprueba tu vídeo";
  const ps = [hi(name), "Hemos revisado tu perfil y ya formas parte de Ritmya. A partir de ahora verás las campañas abiertas y podrás solicitar las que te encajen.", `Recuerda: el precio por vídeo que acuerdas en cada campaña es fijo y lo tienes en tu saldo ${when}.`];
  return build("creator.approved", to, "Tu perfil en Ritmya está aprobado", title, ps, { label: "Ver campañas", href: `${siteUrl()}/app/creador` });
}

export function creatorChangesMail(to: string, name: string, note: string): Mail {
  const title = "Necesitamos algunos cambios en tu perfil";
  const ps = [hi(name), "Hemos revisado tu perfil y antes de aprobarlo necesitamos que ajustes lo siguiente:", `<strong>${esc(note)}</strong>`, "Cuando lo tengas, vuelve a tu perfil y guárdalo; lo revisamos de nuevo lo antes posible."];
  return build("creator.changes", to, "Necesitamos algunos cambios en tu perfil de Ritmya", title, ps, { label: "Ir a mi perfil", href: `${siteUrl()}/app/creador/cuenta` });
}

export function creatorRejectedMail(to: string, name: string, note?: string): Mail {
  const title = "No hemos podido aprobar tu perfil";
  const ps = [hi(name), "Hemos revisado tu perfil y, por ahora, no encaja con lo que buscan las campañas activas. Esto puede cambiar: si tu cuenta crece o cambias de tipo de contenido, escríbenos y lo volvemos a mirar.", ...(note ? [`Motivo: <strong>${esc(note)}</strong>`] : []), "Gracias por registrarte."];
  return build("creator.rejected", to, "Sobre tu perfil en Ritmya", title, ps, { label: "Escribirnos", href: `${siteUrl()}/contacto` });
}

/** Perfil oculto a los artistas (review_status = suspended): puede entrar, pero no aparece ni recibe campañas. */
export function creatorSuspendedMail(to: string, name: string, note: string): Mail {
  const title = "Tu perfil ya no es visible para los artistas";
  const ps = [hi(name), "Hemos ocultado tu perfil de creador: los artistas no lo ven y no puedes apuntarte a campañas nuevas. Puedes seguir entrando en tu panel, ver tu dinero y pedir tus cobros.", ...(note ? [`Motivo: <strong>${esc(note)}</strong>`] : []), "Si crees que es un error, responde a este correo o escríbenos desde la web."];
  return build("creator.hidden", to, "Tu perfil en Ritmya ya no es visible", title, ps, { label: "Escribirnos", href: `${siteUrl()}/contacto` });
}

/** Acceso bloqueado (profiles.status = suspended) (#265, #266). */
export function accountBlockedMail(to: string, name: string, reason: string): Mail {
  const title = "Hemos bloqueado el acceso a tu cuenta";
  const ps = [hi(name), "Hemos bloqueado el acceso a tu cuenta de Ritmya: no podrás entrar en tu panel mientras siga bloqueada.", ...(reason ? [`Motivo: <strong>${esc(reason)}</strong>`] : []), "Si crees que es un error o quieres hablarlo, responde a este correo o escríbenos desde la web."];
  return build("account.blocked", to, "Acceso bloqueado a tu cuenta de Ritmya", title, ps, { label: "Escribirnos", href: `${siteUrl()}/contacto` });
}

export function accountReactivatedMail(to: string, name: string): Mail {
  const title = "Tu cuenta vuelve a estar activa";
  const ps = [hi(name), "Hemos desbloqueado tu cuenta de Ritmya: ya puedes entrar de nuevo en tu panel."];
  return build("account.reactivated", to, "Tu cuenta de Ritmya vuelve a estar activa", title, ps, { label: "Entrar", href: `${siteUrl()}/entrar` });
}

/** Vinculación de una cuenta social rechazada o retirada (#266). */
export function accountLinkMail(to: string, name: string, handle: string, status: "linked" | "rejected" | "unlinked", note?: string): Mail {
  const title = status === "linked" ? "Cuenta vinculada" : status === "rejected" ? "No hemos podido vincular tu cuenta" : "Hemos quitado la vinculación de tu cuenta";
  const ps =
    status === "linked"
      ? [`${hi(name)} hemos verificado tu cuenta <strong>@${esc(handle)}</strong>. ¡A por las campañas!`]
      : status === "rejected"
        ? [`${hi(name)} no hemos podido vincular <strong>@${esc(handle)}</strong> a tu cuenta de Ritmya.`, ...(note ? [`Motivo: ${esc(note)}`] : []), "Revisa que el @ sea el tuyo y vuelve a conectarla desde Cuenta de TikTok en tu panel."]
        : [`${hi(name)} hemos quitado la vinculación de <strong>@${esc(handle)}</strong>: tendrás que volver a conectarla desde Cuenta de TikTok en tu panel.`, ...(note ? [`Motivo: ${esc(note)}`] : [])];
  return build(`account.link_${status}`, to, title, title, ps, { label: "Cuenta de TikTok", href: `${siteUrl()}/app/creador/cuentas-vinculadas` });
}

/* ---------- Correos a organizaciones ---------- */

/** Persona quitada del equipo de una organización (#266). */
export function memberRemovedMail(to: string, name: string, orgName: string): Mail {
  const title = `Ya no tienes acceso a ${orgName}`;
  const ps = [hi(name), `Te hemos quitado del equipo de <strong>${esc(orgName)}</strong> en Ritmya: ya no verás sus campañas ni su saldo.`, "Si crees que es un error, habla con tu organización o escríbenos."];
  return build("org.member_removed", to, title, title, ps, { label: "Escribirnos", href: `${siteUrl()}/contacto` });
}

/** Cambio de estado de una campaña, para creadores aceptados y equipo de la organización (#165, #266). */
export function campaignStatusMail(to: string, name: string, campaign: string, text: string, href: string): Mail {
  const title = `Campaña «${campaign}»`;
  const ps = [hi(name), esc(text)];
  return build("campaign.status", to, title, title, ps, { label: "Ver la campaña", href });
}

/* ---------- Propuestas comerciales ---------- */

/** Propuesta comercial (Admin → Propuestas): enlace a la página pública. `replyTo`: el admin que la envía. */
export function proposalMail(to: string, d: { name: string; company?: string | null; total: string; validUntil: string; href: string; message?: string | null }, replyTo?: string): Mail {
  const who = d.company?.trim() || d.name;
  const title = `Propuesta de Ritmya para ${who}`;
  const ps = [
    hi(d.name),
    ...(d.message?.trim() ? [esc(d.message.trim()).replace(/\n/g, "<br>")] : ["Te enviamos la propuesta que hemos preparado para tu campaña con creadores de TikTok: qué incluye, los precios y las views que esperamos conseguir."]),
    `Total: <strong>${esc(d.total)}</strong>. Válida hasta el ${esc(d.validUntil)}.`,
    "Puedes verla, guardarla en PDF y aceptarla desde el enlace. Si tienes cualquier duda, responde a este correo.",
  ];
  return build("proposal.sent", to, title, title, ps, { label: "Ver la propuesta", href: d.href }, replyTo);
}

/** Aviso interno: un cliente ha aceptado su propuesta. */
export function proposalAcceptedMail(to: string[], d: { name: string; company?: string | null; total: string; href: string }): Mail {
  const who = d.company?.trim() ? `${d.name} (${d.company.trim()})` : d.name;
  const title = "Propuesta aceptada";
  const ps = [`<strong>${esc(who)}</strong> ha aceptado su propuesta de <strong>${esc(d.total)}</strong>.`, "Siguiente paso: darle de alta como organización e invitarle a su panel."];
  return build("admin.proposal_accepted", to, `[Ritmya] ${title}: ${who}`, title, ps, { label: "Ver en el admin", href: d.href });
}

/* ---------- Aviso al admin ---------- */

/** Aviso interno a los admins. `href` = página del admin donde se atiende (ruta relativa; por defecto, Mensajes). */
export function contactNotificationMail(to: string[], d: { name: string; email: string; kind: string; message: string }, href = "/app/admin/mensajes"): Mail {
  const title = `Nuevo mensaje de contacto (${d.kind})`;
  const ps = [`<strong>${esc(d.name)}</strong> · ${esc(d.email)}`, esc(d.message).replace(/\n/g, "<br>")];
  return build("admin.contact", to, `[Ritmya] ${title}`, title, ps, { label: "Ver en el admin", href: `${siteUrl()}${href}` }, d.email);
}

/** Respuesta del equipo a un mensaje de contacto (#177). */
export function contactReplyMail(to: string, name: string, body: string, original: string, replyTo?: string): Mail {
  const title = "Respuesta de Ritmya";
  const ps = [hi(name), esc(body).replace(/\n/g, "<br>"), `<span style="color:#5b6475;font-size:13px">Tu mensaje: «${esc(original.slice(0, 600))}»</span>`];
  return build("contact.reply", to, "Re: tu mensaje a Ritmya", title, ps, undefined, replyTo);
}

/** Plantilla de los correos de captación (outreachMail): no se reintentan desde la bandeja (retryLoggedEmail). */
export const OUTREACH_TEMPLATE = "captacion";

export const adminEmails = () => (process.env.ADMIN_EMAILS || "").split(",").map((s) => s.trim()).filter(Boolean);

/**
 * Destinatarios de los avisos internos: los perfiles con role = 'admin' y status = 'active' (con su email de Auth).
 * ADMIN_EMAILS solo si no hay ninguno (p. ej. antes del primer admin), quitando los emails que ya tienen cuenta: si
 * fueran de un admin activo estarían arriba, así que son admins revocados, suspendidos o aún sin promocionar.
 * Se cachea por petición (React `cache`); fuera de una petición se lee cada vez.
 */
export const adminRecipients = cache(async (): Promise<string[]> => {
  const admin = createAdminClient();
  try {
    const { data: profs, error } = await admin.from("profiles").select("id").eq("role", "admin").eq("status", "active");
    if (error) throw error;
    const ids = (profs ?? []).map((p) => p.id);
    if (ids.length) {
      const { data: users, error: uErr } = await admin.rpc("auth_users_by_ids", { p_ids: ids });
      if (uErr) throw uErr;
      const list = [...new Set((users ?? []).map((u) => deliverableEmail(u.email)).filter((e): e is string => !!e))];
      if (list.length) return list;
    }
    const fallback: string[] = [];
    for (const e of adminEmails()) {
      const { data: found, error: fErr } = await admin.rpc("find_user_by_email", { p_email: e });
      if (fErr) throw fErr;
      if (!found?.length) fallback.push(e);
    }
    return fallback;
  } catch (e) {
    // Sin leer la base de datos no sabemos quién está revocado: mejor no avisar que avisar a quien ya no debe.
    reportError("adminRecipients", e);
    return [];
  }
});

/** Correo sencillo con la plantilla de la marca y un botón al panel. */
export function simpleMail(to: string, title: string, text: string, cta: Cta = { label: "Ir a mi panel", href: `${siteUrl()}/app/creador` }, template = "simple"): Mail {
  return build(template, to, title, title, [esc(text)], cta);
}

/**
 * Correo de captación de creadores (Admin → Creadores → Captación): texto libre ya personalizado, botón de registro,
 * pie con el enlace de baja y cabeceras List-Unsubscribe (un clic en Gmail/Apple Mail). Sale desde EMAIL_OUTREACH_FROM
 * si está configurado (subdominio aparte: una tanda marcada como spam no afecta a los correos de la plataforma).
 */
export function outreachMail(opts: { to: string; subject: string; title: string; paragraphs: string[]; cta: Cta; unsubscribeUrl: string; handle?: string; replyTo?: string; from?: string }): Mail {
  const ps = opts.paragraphs.map((p) => esc(p).replace(/\n/g, "<br>"));
  // Por qué le escribimos (pregunta 6 de Codex): contacto profesional publicado en su perfil público.
  const why = `Te escribimos porque publicas este email como contacto profesional en tu perfil público${opts.handle ? ` de TikTok (@${opts.handle})` : ""}.`;
  const footer = `${esc(why)} Si no quieres recibir más correos de Ritmya, <a href="${esc(opts.unsubscribeUrl)}" style="color:#5b6475">date de baja aquí</a> (un clic, sin preguntas).<br>Ritmya · <a href="${esc(siteUrl())}" style="color:#5b6475">${esc(siteUrl().replace(/^https?:\/\//, ""))}</a>`;
  const text = [...plain(opts.title, ps, opts.cta).split("\n").slice(0, -1), "", why, `Si no quieres más correos de Ritmya: ${opts.unsubscribeUrl}`, "Ritmya"].join("\n");
  return {
    to: opts.to,
    subject: opts.subject,
    html: layout({ title: opts.title, paragraphs: ps, cta: opts.cta, footer }),
    text,
    replyTo: opts.replyTo,
    template: OUTREACH_TEMPLATE,
    from: opts.from,
    headers: { "List-Unsubscribe": `<${opts.unsubscribeUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

/** Remitente de captación: EMAIL_OUTREACH_FROM ("Martín de Ritmya <martin@contacto.ritmya.com>") o, si no está, el de la plataforma. */
export function outreachFromStatus(): { ok: boolean; from: string; detail: string } {
  const f = process.env.EMAIL_OUTREACH_FROM?.trim();
  if (f) return { ok: true, from: f, detail: "Remitente de captación propio (EMAIL_OUTREACH_FROM)." };
  const base = emailFromStatus();
  return { ok: base.ok, from: base.from, detail: "Sin EMAIL_OUTREACH_FROM: los correos de captación salen desde el remitente de la plataforma. Mejor un subdominio aparte verificado en Resend." };
}
