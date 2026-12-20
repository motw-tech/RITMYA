import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, mailDone, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { evaluateBonuses, measurePublishedVideos, payPendingPublications, verifyPendingPublications } from "@/lib/views";
import { snapshotPreviousQuarter } from "@/lib/ranking";
import { sendEachOnce, sendOnce } from "@/lib/cron/run";
import { deliverableEmail, notifyOrg, userEmail } from "@/lib/notify";
import { alertCronProblems } from "@/lib/cron/status";
import { reportError } from "@/lib/db";
import { fetchAll, inChunks } from "@/lib/paginate";
import { todayMadrid } from "@/lib/creator/rules";
import { autoApproveDueVideos, drainCronNotices, expireDeadlines, finishDueCampaigns } from "@/lib/campaign-flow";
import { warnExpiringCounters } from "@/lib/cron/counter-warnings";
import { collabDeadlines } from "@/lib/cron/collab-deadlines";
import { closePastEvents } from "@/lib/event-flow";
import { settlePrizes } from "@/lib/prize-settle";
import { outreachJob } from "@/lib/outreach";
import { purgeOldContactMessages } from "@/lib/cron/contact-purge";
import { refreshStaleCreatorStats } from "@/lib/creator-stats-refresh";
import { getCampaignFlow } from "@/lib/campaign-settings";

/**
 * Tareas programadas (#222). Todas son idempotentes: se pueden relanzar sin duplicar dinero ni avisos.
 * Plazos automáticos (auditoría de Joan, 05/12/2026; tarea «plazos», cada hora): contraofertas que caducan a las 24 h
 * (aviso a 1 h), bajas por plazo vencido sin «Darle 24 h más» y vídeos aprobados solos a las 72 h. También se terminan
 * las campañas con la fecha de fin pasada (#F2).
 */

const db = () => createAdminClient();
const HOUR = 3_600_000;

/** Emails del equipo activo; lanza si no se puede leer (el aviso se reintenta, ver sendOnce). */
async function orgEmails(orgId: string): Promise<string[]> {
  const { data, error } = await db().from("organization_members").select("email").eq("org_id", orgId).eq("status", "active");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((m) => deliverableEmail(m.email) ?? []);
}


/**
 * Aviso al equipo: correo a cada miembro y, cuando sale, aviso en su panel (que manda también el push de la app). Si
 * el correo falla, sendOnce lo reintenta y el aviso del panel no se repite.
 */
async function tellOrg(key: string, orgId: string, subject: string, text: string, label: string, href: string): Promise<boolean> {
  const done = await sendEachOnce(`${key}:mail`, (await orgEmails(orgId)).map((to) => simpleMail(to, subject, text, { label, href: `${siteUrl()}${href}` })));
  if (done) await notifyOrg(orgId, subject, text, href, { kind: "deadline", email: false });
  return done;
}

const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

/**
 * Avisos de plazos: subir el borrador (deadline_at de la propuesta) y publicar tras la aprobación (publish_deadline_at).
 * Con hora límite: lo que no cabe se avisa en la siguiente pasada (cada aviso va con sendOnce).
 */
export async function deadlineNotices(opts: { deadline?: number } = {}) {
  const admin = db();
  const now = Date.now();
  const deadline = opts.deadline ?? now + 240_000;
  const soon = new Date(now + 24 * HOUR).toISOString();
  // Retrasos de hasta 60 días (N4, auditoría 05/12/2026: con 7 días, los de 12 a 21 días ya no recibían nada). Cada
  // aviso sale una vez por plazo (sendOnce), así que mirar más atrás no repite ninguno.
  const weekAgo = new Date(now - 60 * 24 * HOUR).toISOString();
  let sent = 0;
  let deferred = 0;
  const outOfTime = () => Date.now() > deadline - 15_000;
  // La ventana del artista para dar más tiempo sale de Parámetros (antes, «24 h» fijo en el texto; auditoría post-Joan).
  const extendWindow = (await getCampaignFlow()).extend_window_hours;

  // 1. Borrador: propuestas aceptadas de campañas en curso sin ningún vídeo que cuente (los rechazados y anulados no
  // cuentan, #330). El filtro lo hace SQL (draft_deadline_applications) y se lee todo, por páginas con orden total.
  // Una consulta que falla no puede pasar por «nada que avisar»: fetchAll lanza y la tarea queda como fallida.
  const apps = await fetchAll((from, to) => admin.rpc("draft_deadline_applications", { p_from: weekAgo, p_to: soon }).range(from, to));
  // Por lotes de 200 ids (#auditoría I8): un .in() con cientos de UUID no cabe en la URL. Lanza si falla.
  const camps = await inChunks(apps.map((a) => a.campaign_id), (ids) => admin.from("campaigns").select("id, name, org_id, status, end_date").in("id", ids));
  const campById = new Map(camps.map((c) => [c.id, c]));
  for (const a of apps) {
    const c = campById.get(a.campaign_id);
    if (!c || !["approved", "active"].includes(c.status) || !a.deadline_at) continue;
    if (outOfTime()) {
      deferred++;
      continue;
    }
    const late = new Date(a.deadline_at).getTime() < now;
    // Con el plazo en la clave: si cambia (reanudar una pausa lo alarga), el aviso del plazo nuevo también sale.
    const key = `${late ? "draft-late" : "draft-24h"}:${a.id}:${new Date(a.deadline_at).getTime()}`;
    const due = when(a.deadline_at);
    // Cada aviso se reserva por separado (creador y equipo): si uno falla, se reintenta solo ese (sendOnce).
    await sendOnce(key, async () => {
      // Campaña ya terminada (end_date pasada): submit_video no admite el borrador, así que no se le pide subirlo (D1-4).
      const ended = !!c.end_date && c.end_date < todayMadrid();
      const email = ended ? null : await userEmail(a.creator_id);
      // La parte del equipo se reserva aparte: si al reintentar ya salió, no se repite.
      const orgDone = !late || (await sendOnce(`${key}:org`, () => tellOrg(`${key}:org`, c.org_id, `Un creador no ha entregado a tiempo · ${c.name}`, `Un creador de «${c.name}» no ha publicado su vídeo en el plazo (${due}). Tienes ${extendWindow} h desde el fin del plazo para darle más tiempo desde la pestaña Creadores; si no, saldrá de la campaña y lo que tenía reservado volverá al presupuesto.`, "Ver la campaña", `/app/artista/campanas/${c.id}?t=creadores`)));
      if (!email) return orgDone;
      const creatorDone = await sendOnce(`${key}:creator`, async () => {
        const r = await sendEmail(
          late
            ? simpleMail(email, `Plazo vencido · ${c.name}`, `El plazo para publicar tu vídeo en «${c.name}» terminó el ${due}. Publícalo y pega el enlace cuanto antes desde Mis vídeos: si no, saldrás de la campaña. Escríbenos si tienes algún problema.`, { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` })
            : simpleMail(email, `Te quedan menos de 24 h · ${c.name}`, `Recuerda: tienes hasta el ${due} para publicar tu vídeo en «${c.name}» y pegar el enlace.`, { label: "Enviar mi vídeo", href: `${siteUrl()}/app/creador/videos` }),
        );
        if (r.ok) sent++;
        return mailDone(r);
      });
      return creatorDone && orgDone;
    });
  }

  // 2. Publicación: borradores aprobados sin enlace (o con un enlace no válido) cerca o fuera del plazo. Todos, por
  // páginas con orden total (plazo, id); las campañas por lotes de 200 ids. Lanza si algo falla. Con la campaña o la
  // organización en pausa, o el creador sin aprobar, no se avisa: el plazo no corre (después se alarga lo que duró).
  // El filtro lo hace SQL (publish_deadline_videos), como draft_deadline_applications.
  const vids = await fetchAll((from, to) => admin.rpc("publish_deadline_videos", { p_from: weekAgo, p_to: soon }).range(from, to));
  const vCamps = new Map((await inChunks(vids.map((v) => v.campaign_id), (ids) => admin.from("campaigns").select("id, name, org_id, status").in("id", ids))).map((c) => [c.id, c]));
  for (const v of vids) {
    const c = vCamps.get(v.campaign_id);
    if (!c || !v.publish_deadline_at || c.status === "paused") continue;
    if (outOfTime()) {
      deferred++;
      continue;
    }
    const late = new Date(v.publish_deadline_at).getTime() < now;
    const key = `${late ? "pub-late" : "pub-24h"}:${v.id}:${new Date(v.publish_deadline_at).getTime()}`;
    const due = when(v.publish_deadline_at);
    await sendOnce(key, async () => {
      const email = await userEmail(v.creator_id);
      // La parte del equipo se reserva aparte: si al reintentar ya salió, no se repite.
      const orgDone = !late || (await sendOnce(`${key}:org`, () => tellOrg(`${key}:org`, c.org_id, `Vídeo aprobado sin publicar · ${c.name}`, `Un vídeo aprobado de «${c.name}» sigue sin publicarse (plazo: ${due}). Le hemos recordado al creador que lo publique.`, "Ver la campaña", `/app/artista/campanas/${c.id}?t=videos`)));
      if (!email) return orgDone;
      const creatorDone = await sendOnce(`${key}:creator`, async () => {
        const r = await sendEmail(
          late
            ? simpleMail(email, `Publica tu vídeo · ${c.name}`, `Tu borrador de «${c.name}» está aprobado pero aún no has pegado el enlace de la publicación (el plazo era el ${due}). Publícalo en tu red y pega el enlace en Mis campañas → Pendientes de publicar cuanto antes.`, { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` })
            : simpleMail(email, `Publica tu vídeo antes del ${due} · ${c.name}`, `Tu borrador de «${c.name}» está aprobado. Publícalo en tu red con el sound, los hashtags y las menciones de la campaña y pega el enlace en Mis campañas → Pendientes de publicar antes del ${due}.`, { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` }),
        );
        if (r.ok) sent++;
        return mailDone(r);
      });
      return creatorDone && orgDone;
    });
  }
  return { sent, drafts_checked: apps.length, publications_checked: vids.length, deadline_deferred: deferred };
}

/** Conciliación diaria de saldos, cargos y cobros. Si algo no cuadra, avisa a los admins (una vez al día). */
export async function reconcile() {
  const { data, error } = await db().rpc("reconciliation_report");
  if (error) throw new Error(error.message);
  const r = data as { ok: boolean; issues: { type: string }[] };
  if (!r.ok) {
    const byType = r.issues.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.type]: (acc[i.type] ?? 0) + 1 }), {});
    const day = new Date().toISOString().slice(0, 10);
    const admins = await adminRecipients();
    if (admins.length) await sendOnce(`reconcile:${day}`, async () => {
      const labels: Record<string, string> = {
        payout_amount: "cobros cuyo importe no coincide con sus movimientos",
        payout_paid_earnings: "cobros pagados con movimientos sin marcar como pagados",
        earning_charge: "movimientos cuyo cargo a la organización no cuadra",
        video_unpaid: "vídeos que deberían estar pagados y no lo están",
        org_negative: "organizaciones por debajo de su crédito",
        campaign_overspent: "campañas que han gastado más que su presupuesto",
        referral_orphan: "comisiones de referido vivas de movimientos cancelados (corrígelas con un ajuste)",
        payment_incident: "incidencias de la pasarela sin resolver (importes distintos, devoluciones o contracargos)",
      };
      const lines = Object.entries(byType).map(([k, n]) => `${n} ${labels[k] ?? k}`).join("; ");
      return await sendEachOnce(`reconcile:${day}:mail`, admins.map((to) => simpleMail(to, "Conciliación: hay diferencias", `La conciliación diaria ha encontrado: ${lines}. El detalle, con enlaces a cada cobro, organización, campaña o creador, está en Dinero → Conciliación.`, { label: "Ver la conciliación", href: `${siteUrl()}/app/admin/dinero#conciliacion` })));
    }, byType);
    return { ok: false, issues: r.issues.length, by_type: byType, detail: r.issues.slice(0, 50) };
  }
  return { ok: true, issues: 0 };
}

/** Pedidos de recarga sin respuesta del banco en 24 h: pasan a cancelados con la nota «Caducado sin pago» (#339). */
export async function expireTopUps() {
  const { data, error } = await db().rpc("expire_payment_orders", { p_hours: 24 });
  if (error) throw new Error(error.message);
  return { expired_orders: data ?? 0 };
}

/**
 * Limpieza del bucket privado (#312): archivos de vídeo o grabaciones que no usa nadie tras 7 días (subidas
 * abandonadas), borradores rechazados o sustituidos hace más de 90 días y borradores aprobados con la publicación
 * verificada y cobrada hace más de 90 días (#auditoría I2). Nunca toca facturas.
 */
export async function cleanPrivateStorage(opts: { orphanDays?: number; oldDays?: number; limit?: number } = {}) {
  const admin = db();
  const { data, error } = await admin.rpc("storage_cleanup_candidates", { p_orphan_days: opts.orphanDays ?? 7, p_old_days: opts.oldDays ?? 90, p_limit: opts.limit ?? 500 });
  if (error) throw new Error(error.message);
  const rows = data ?? [];
  let removed = 0;
  let errors = 0;
  for (let i = 0; i < rows.length; i += 100) {
    const chunk = rows.slice(i, i + 100);
    const { error: e } = await admin.storage.from("privado").remove(chunk.map((r) => r.name));
    if (e) {
      errors += chunk.length;
      reportError("limpieza: borrar archivos", e, { n: chunk.length });
      continue;
    }
    removed += chunk.length;
    // Los borradores antiguos (y los aprobados ya publicados y cobrados, #auditoría I2) se quedan sin archivo; el registro se conserva.
    const ids = chunk.filter((r) => (r.reason === "old_version" || r.reason === "approved_draft") && r.video_id).map((r) => r.video_id as string);
    if (ids.length) {
      const { error: u } = await admin.from("campaign_videos").update({ file_path: null }).in("id", ids).in("status", ["rejected", "replaced", "approved"]);
      if (u) {
        errors++;
        reportError("limpieza: quitar file_path", u, { n: ids.length });
      }
    }
  }
  const by = rows.reduce<Record<string, number>>((acc, r) => ({ ...acc, [r.reason]: (acc[r.reason] ?? 0) + 1 }), {});
  return { candidates: rows.length, removed, errors, ...by };
}

/** Resumen de los bonus pendientes al cierre (para el registro de la ejecución), calculado en SQL sin tope de filas. */
async function pendingBonusSummary() {
  const { data, error } = await db().rpc("pending_bonus_totals");
  if (error) throw new Error(error.message);
  const t = (data ?? {}) as { count?: number; cents?: number };
  return { pending_bonus: Number(t.count ?? 0), pending_bonus_eur: formatMoney(Number(t.cents ?? 0)) };
}

/**
 * Ejecuta las partes de una tarea una tras otra, cada una en su propio try/catch: si una falla, las demás se ejecutan
 * igual. Al final, si alguna falló, lanza un error con todas (runJob la registra como fallida en cron_runs).
 */
async function runParts(parts: [string, () => Promise<Record<string, unknown>>][]): Promise<Record<string, unknown>> {
  let out: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const [name, fn] of parts) {
    try {
      out = { ...out, ...(await fn()) };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      reportError(`cron: ${name}`, e);
      failed.push(`${name}: ${msg}`);
    }
  }
  if (failed.length) throw new Error(`Han fallado ${failed.length} parte(s): ${failed.join(" · ")} — Resultado del resto: ${JSON.stringify(out).slice(0, 1500)}`);
  return out;
}

export const CRON_JOBS: Record<string, () => Promise<Record<string, unknown>>> = {
  /** Diario (mañana): captación de creadores — registros, búsquedas en TikTok y correos hasta el límite del día. */
  captacion: () => outreachJob(),
  /** Diario: views de los vídeos publicados (TikTok con Chartex; Instagram y YouTube con Apify). */
  views: () => measurePublishedVideos(),
  /**
   * Diario: vuelve a leer las cifras de los creadores aprobados que llevan más de stats_refresh_days días (7) sin leer
   * y recalcula su precio (C4 de la auditoría de Joan, 06/12/2026).
   */
  cifras: () => refreshStaleCreatorStats({ deadline: Date.now() + 240_000 }),
  /**
   * Diario: primero paga las publicaciones verificadas que esperaban saldo de la organización (abono al publicar) y
   * después verifica los enlaces pegados que siguen pendientes. Los errores de las dos partes suman en `errors`.
   */
  publicaciones: async () => {
    // Las dos partes comparten la hora límite, contada desde el inicio de la tarea (maxDuration = 300 s).
    const deadline = Date.now() + 240_000;
    let errors = 0;
    const out = await runParts([
      ["pagos pendientes", async () => {
        const pay = await payPendingPublications({ deadline });
        errors += pay.errors;
        return { pending_payments: pay };
      }],
      ["verificación", async () => {
        const r = await verifyPendingPublications({ deadline });
        errors += r.errors;
        return { ...r };
      }],
    ]);
    return { ...out, errors };
  },
  /**
   * Diario, después de medir: reparte la bolsa de premios de las campañas cerradas (top 3 por views al cerrar frente a
   * la media de cada creador) y termina los bonus por vídeo que siguen en juego de campañas anteriores.
   */
  bonus: async () => {
    const deadline = Date.now() + 240_000;
    // Los errores de las dos partes suman en `errors` (el campo que mira cron_runs): un reparto de premios que falla en
    // una campaña no puede dejar la tarea como «Correcta» y sin aviso al equipo.
    let errors = 0;
    const out = await runParts([
      ["bolsa de premios", async () => {
        const prizes = await settlePrizes({ deadline });
        errors += prizes.prize_errors;
        return { ...prizes };
      }],
      // Lo que queda de la hora límite común (maxDuration = 300 s).
      ["bonus por vídeo", async () => {
        const bonus = await evaluateBonuses({ budgetMs: Math.max(30_000, deadline - Date.now()) });
        errors += bonus.errors;
        return { ...bonus, ...(await pendingBonusSummary()) };
      }],
    ]);
    return { ...out, errors };
  },
  /**
   * Cada hora: termina las campañas con la fecha de fin pasada (#F3) y aplica los plazos automáticos (auditoría de Joan,
   * 05/12/2026): caducan las contraofertas sin respuesta, salen los creadores fuera de plazo (liberando su reserva) y
   * se aprueban solos los vídeos sin revisar. Los avisos de esos cambios quedan en una cola en la misma transacción y
   * se envían con hora límite (drainCronNotices): si la función se corta, lo que falta sale en la siguiente pasada.
   * El aviso de que se acaba el plazo de una contraoferta (counter_warn_hours antes) va justo después de los plazos
   * vencidos y antes de la aprobación automática, que puede gastar el tiempo de la pasada (L-P2). Al final, los avisos
   * de plazos (cada uno una sola vez).
   */
  plazos: async () => {
    const deadline = Date.now() + 240_000;
    return runParts([
      ["campañas terminadas", async () => ({ ...(await finishDueCampaigns()) })],
      ["plazos vencidos", async () => ({ ...(await expireDeadlines()) })],
      ["contraofertas por caducar", async () => ({ ...(await warnExpiringCounters({ deadline, hours: (await getCampaignFlow()).counter_warn_hours })) })],
      // Bloque 6b: pasos de las colaboraciones directas (aviso 4 h antes, vencimiento y cancelación sola).
      ["colaboraciones con pasos", async () => ({ ...(await collabDeadlines()) })],
      ["aprobación automática", async () => ({ ...(await autoApproveDueVideos({ deadline })) })],
      ["cola de avisos", async () => ({ ...(await drainCronNotices({ deadline })) })],
      ["avisos de plazos", async () => ({ ...(await deadlineNotices({ deadline })) })],
      // Cada hora y no solo en la conciliación diaria (LOG-1): una tarea parada se avisa en horas, no al día siguiente.
      // alertCronProblems manda como mucho un correo al día por tarea y estado.
      ["tareas programadas", async () => ({ cron: await alertCronProblems({ exclude: "plazos" }) })],
    ]);
  },
  /**
   * Diario: caduca los pedidos de recarga abandonados (#339), concilia saldos y cobros, guarda la foto del ranking al
   * cerrar cada trimestre y revisa que las demás tareas se ejecuten (#313).
   */
  conciliacion: async () => {
    // Antes de conciliar se reintentan los pagos de publicaciones que esperaban saldo (así no salen como diferencia si ya hay saldo).
    // Cada parte por separado: si una falla, las demás se ejecutan igual y al final la tarea queda como fallida.
    return runParts([
      ["pagos pendientes", async () => {
        const pay = await payPendingPublications();
        return { pending_payments: pay, errors: pay.errors };
      }],
      ["pedidos caducados", async () => ({ ...(await expireTopUps()) })],
      ["conciliación", async () => ({ ...(await reconcile()) })],
      ["ranking", async () => ({ ranking: await snapshotPreviousQuarter() })],
      ["tareas programadas", async () => ({ cron: await alertCronProblems() })],
    ]);
  },
  /**
   * Diario: limpieza de archivos abandonados del bucket privado (#312), cierre de los eventos ya celebrados y reintento
   * de las revocaciones de Sign in with Apple que fallaron al borrar una cuenta (App Store 5.1.1(v)) y purga de los
   * mensajes de contacto con más de 12 meses.
   */
  limpieza: async () => {
    // Cada parte por separado (runParts): si falla la limpieza de archivos, los eventos y Apple se hacen igual.
    let errors = 0;
    const out = await runParts([
      ["archivos", async () => {
        const files = await cleanPrivateStorage();
        errors += Number(files.errors) || 0;
        return { ...files };
      }],
      ["eventos", async () => {
        const events = await closePastEvents();
        errors += events.errors;
        return { events_closed: events.closed };
      }],
      ["revocaciones de Apple", async () => {
        const { retryAppleRevocations } = await import("@/lib/apple-auth");
        const apple = await retryAppleRevocations();
        errors += apple.errors;
        return { apple_revocations: apple };
      }],
      ["mensajes de contacto", async () => ({ ...(await purgeOldContactMessages()) })],
    ]);
    return { ...out, errors };
  },
};
