import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { mailDone, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { userContact } from "@/lib/notify";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { sendOnce } from "@/lib/cron/run";

const HOUR = 3_600_000;
const madridDay = (t: number) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });

/**
 * Texto del aviso de una contraoferta por caducar (L-P2 de la auditoría post-Joan). Si la hora ya pasó (la pasada
 * anterior no llegó a tiempo, p. ej. por una hora sin pasada) no se dice «te queda 1 h»: se dice que el plazo ya terminó.
 */
export function counterWarningMail(o: { campaign: string; campaignId: string; expiresAt: string; now?: number }): { subject: string; text: string; cta: { label: string; href: string } } {
  const now = o.now ?? Date.now();
  const exp = new Date(o.expiresAt).getTime();
  const time = new Date(exp).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
  const at = madridDay(exp) === madridDay(now) ? `las ${time}` : madridDay(exp) === madridDay(now + 24 * HOUR) ? `mañana a las ${time}` : `el ${new Date(exp).toLocaleDateString("es-ES", { day: "numeric", month: "numeric", timeZone: "Europe/Madrid" })} a las ${time}`;
  const cta = { label: "Responder", href: `${siteUrl()}/app/creador/campanas/${o.campaignId}` };
  if (exp <= now) {
    return {
      subject: `Plazo terminado · contraoferta de ${o.campaign}`,
      text: `El plazo para responder a la contraoferta de «${o.campaign}» terminó a ${at}: caducará y no entrarás en la campaña. Si sigue abierta, puedes volver a proponer tu precio.`,
      cta: { label: "Ver campañas", href: `${siteUrl()}/app/creador/campanas` },
    };
  }
  const left = Math.max(1, Math.ceil((exp - now) / HOUR));
  return {
    subject: `${left === 1 ? "Te queda" : "Te quedan"} ${left} h · contraoferta de ${o.campaign}`,
    text: `Tienes una contraoferta sin responder en «${o.campaign}». Si no la aceptas o rechazas antes de ${at}, caducará y no entrarás en la campaña.`,
    cta,
  };
}

/** Correo + aviso del panel y push al creador, cada uno una sola vez (mismas claves que el aviso anterior). */
async function tellCreatorOnce(creatorId: string, key: string, m: ReturnType<typeof counterWarningMail>): Promise<boolean> {
  // El correo va sin su push: el push ya sale arriba (LOG-04 de Codex: el creador recibía dos notificaciones).
  await sendOnce(`${key}:push`, async () => {
    await pushCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    return true;
  });
  return sendOnce(`${key}:creator`, async () => {
    const c = await userContact(creatorId);
    if (c.error) return false; // no se pudo leer: se reintenta
    const notice = () => addCreatorNotice(creatorId, { title: m.subject, body: m.text, href: m.cta.href });
    if (!c.email) {
      await notice();
      return true;
    }
    const done = mailDone(await sendEmail({ ...simpleMail(c.email, m.subject, m.text, m.cta), push: undefined }));
    if (done) await notice();
    return done;
  });
}

/**
 * Tarea horaria: aviso al creador de que se le acaba el plazo de una contraoferta, `hours` antes (counter_warn_hours
 * de Parámetros; 0 = sin aviso). counters_expiring devuelve también las ya vencidas que aún no han caducado, así que
 * un aviso que no entró en la ventana de una pasada sale en la siguiente, con el texto de plazo terminado. Una vez por
 * contraoferta y hora de caducidad (`counter-expiring:<id>:<expires_at>`).
 */
export async function warnExpiringCounters(opts: { deadline: number; hours: number }): Promise<{ counter_warnings: number; counter_deferred: number }> {
  if (!(opts.hours > 0)) return { counter_warnings: 0, counter_deferred: 0 };
  const admin = createAdminClient();
  // Una hora más de ventana (LOG-03 de Codex): la tarea pasa cada hora, así que con la ventana justa el aviso de «1 h»
  // podía salir a un minuto del final. Con el margen sale entre `hours` y `hours` + 1 antes, con la hora exacta.
  // Por páginas (PERF-02 de Codex): la API devuelve como mucho 1.000 filas por llamada.
  const data: { id: string; campaign_id: string; creator_id: string; expires_at: string }[] = [];
  for (let from = 0; ; from += COUNTERS_PAGE) {
    const { data: page, error } = await admin.rpc("counters_expiring", { p_within_hours: opts.hours + 1 }).range(from, from + COUNTERS_PAGE - 1);
    if (error) throw new Error(error.message);
    data.push(...(page ?? []));
    if (!page || page.length < COUNTERS_PAGE) break;
  }
  let warned = 0;
  let deferred = 0;
  // Los nombres de las campañas de una vez, no uno por contraoferta (PERF-02).
  const names = new Map<string, string>();
  const ids = [...new Set(data.map((r) => r.campaign_id))];
  for (let i = 0; i < ids.length; i += 200) {
    const { data: cs, error: nameError } = await admin.from("campaigns").select("id, name").in("id", ids.slice(i, i + 200));
    if (nameError) throw new Error(nameError.message);
    for (const c of cs ?? []) names.set(c.id, c.name);
  }
  for (const a of data) {
    if (Date.now() > opts.deadline - 15_000) {
      deferred++;
      continue;
    }
    const m = counterWarningMail({ campaign: names.get(a.campaign_id) ?? "la campaña", campaignId: a.campaign_id, expiresAt: a.expires_at });
    if (await tellCreatorOnce(a.creator_id, `counter-expiring:${a.id}:${a.expires_at}`, m)) warned++;
  }
  return { counter_warnings: warned, counter_deferred: deferred };
}

/** Filas por página al leer counters_expiring (el máximo de la API es 1.000). */
const COUNTERS_PAGE = 1000;
