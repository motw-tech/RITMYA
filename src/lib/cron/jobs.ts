import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, mailDone, sendEmail, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { evaluateBonuses, measurePublishedVideos, payPendingPublications, verifyPendingPublications } from "@/lib/views";
import { snapshotPreviousQuarter } from "@/lib/ranking";
import { sendOnce } from "@/lib/cron/run";
import { deliverableEmail, userEmail } from "@/lib/notify";
import { alertCronProblems } from "@/lib/cron/status";
import { reportError } from "@/lib/db";
import { inChunks } from "@/lib/paginate";
import { todayMadrid } from "@/lib/creator/rules";
import { expireUnpublishedApprovals, finishDueCampaigns } from "@/lib/campaign-flow";

/**
 * Tareas programadas (#222). Todas son idempotentes: se pueden relanzar sin duplicar dinero ni avisos.
 * Lo que depende del flujo de campaña en espera (#288) — aprobaciones automáticas o bajas por plazo — NO se hace:
 * solo se avisa. Sí se terminan las campañas con la fecha de fin pasada y caducan los aprobados sin publicar (#F2, #F3).
 */

const db = () => createAdminClient();
const HOUR = 3_600_000;

/** Emails del equipo activo; lanza si no se puede leer (el aviso se reintenta, ver sendOnce). */
async function orgEmails(orgId: string): Promise<string[]> {
  const { data, error } = await db().from("organization_members").select("email").eq("org_id", orgId).eq("status", "active");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((m) => deliverableEmail(m.email) ?? []);
}

/** Avisos a una lista (equipo, admins): hecho si alguno ha salido; los que fallen quedan en la bandeja de correos. */
const listDone = (r: { sent: number; total: number; skipped: number }) => !r.total || r.sent > 0 || r.skipped === r.total;

const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Madrid" });

/** Avisos de plazos: subir el borrador (deadline_at de la propuesta) y publicar tras la aprobación (publish_deadline_at). */
export async function deadlineNotices() {
  const admin = db();
  const now = Date.now();
  const soon = new Date(now + 24 * HOUR).toISOString();
  const weekAgo = new Date(now - 7 * 24 * HOUR).toISOString();
  let sent = 0;

  // 1. Borrador: propuestas aceptadas sin ningún vídeo que cuente (los rechazados y anulados no cuentan, #330).
  const { data: apps, error: appsError } = await admin.from("campaign_applications").select("id, campaign_id, creator_id, deadline_at").eq("status", "accepted").not("deadline_at", "is", null).lte("deadline_at", soon).gte("deadline_at", weekAgo).limit(1000);
  // Una consulta que falla no puede pasar por «nada que avisar»: la tarea queda como fallida.
  if (appsError) throw new Error(appsError.message);
  const appIds = (apps ?? []).map((a) => a.id);
  // Por lotes de 200 ids (#auditoría I8): un .in() con cientos de UUID no cabe en la URL. Lanza si falla.
  const withVideo = await inChunks(appIds, (ids) => admin.from("campaign_videos").select("application_id").in("application_id", ids).not("status", "in", "(rejected,cancelled)"));
  const has = new Set(withVideo.map((v) => v.application_id));
  const camps = await inChunks((apps ?? []).map((a) => a.campaign_id), (ids) => admin.from("campaigns").select("id, name, org_id, status, end_date").in("id", ids));
  for (const a of apps ?? []) {
    const c = camps.find((x) => x.id === a.campaign_id);
    if (!c || has.has(a.id) || !["approved", "active"].includes(c.status) || !a.deadline_at) continue;
    const late = new Date(a.deadline_at).getTime() < now;
    const key = `${late ? "draft-late" : "draft-24h"}:${a.id}`;
    const due = when(a.deadline_at);
    // Cada aviso se reserva por separado (creador y equipo): si uno falla, se reintenta solo ese (sendOnce).
    await sendOnce(key, async () => {
      // Campaña ya terminada (end_date pasada): submit_video no admite el borrador, así que no se le pide subirlo (D1-4).
      const ended = !!c.end_date && c.end_date < todayMadrid();
      const email = ended ? null : await userEmail(a.creator_id);
      // La parte del equipo se reserva aparte: si al reintentar ya salió, no se repite.
      const orgDone = !late || (await sendOnce(`${key}:org`, async () => listDone(await sendEmails((await orgEmails(c.org_id)).map((to) => simpleMail(to, `Un creador no ha entregado a tiempo · ${c.name}`, `Un creador de «${c.name}» no ha subido su borrador en el plazo (${due}). Puedes darle un aviso o de baja desde la pestaña Creadores.`, { label: "Ver la campaña", href: `${siteUrl()}/app/artista/campanas/${c.id}?t=creadores` }))))));
      if (!email) return orgDone;
      const creatorDone = await sendOnce(`${key}:creator`, async () => {
        const r = await sendEmail(
          late
            ? simpleMail(email, `Plazo vencido · ${c.name}`, `El plazo para subir tu borrador en «${c.name}» terminó el ${due}. Súbelo cuanto antes desde Mis vídeos o escríbenos si tienes algún problema.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
            : simpleMail(email, `Te quedan menos de 24 h · ${c.name}`, `Recuerda: tienes hasta el ${due} para subir el borrador de tu vídeo en «${c.name}».`, { label: "Subir mi vídeo", href: `${siteUrl()}/app/creador/videos` }),
        );
        if (r.ok) sent++;
        return mailDone(r);
      });
      return creatorDone && orgDone;
    });
  }

  // 2. Publicación: borradores aprobados sin enlace (o con un enlace no válido) cerca o fuera del plazo.
  const { data: vids, error: vidsError } = await admin.from("campaign_videos").select("id, campaign_id, creator_id, publish_deadline_at").eq("status", "approved").in("publication_status", ["pending", "failed"]).not("publish_deadline_at", "is", null).lte("publish_deadline_at", soon).gte("publish_deadline_at", weekAgo).limit(1000);
  if (vidsError) throw new Error(vidsError.message);
  const vCampaignIds = [...new Set((vids ?? []).map((v) => v.campaign_id))];
  const { data: vCamps } = vCampaignIds.length ? await admin.from("campaigns").select("id, name, org_id").in("id", vCampaignIds) : { data: [] as { id: string; name: string; org_id: string }[] };
  for (const v of vids ?? []) {
    const c = vCamps?.find((x) => x.id === v.campaign_id);
    if (!c || !v.publish_deadline_at) continue;
    const late = new Date(v.publish_deadline_at).getTime() < now;
    const key = `${late ? "pub-late" : "pub-24h"}:${v.id}`;
    const due = when(v.publish_deadline_at);
    await sendOnce(key, async () => {
      const email = await userEmail(v.creator_id);
      // La parte del equipo se reserva aparte: si al reintentar ya salió, no se repite.
      const orgDone = !late || (await sendOnce(`${key}:org`, async () => listDone(await sendEmails((await orgEmails(c.org_id)).map((to) => simpleMail(to, `Vídeo aprobado sin publicar · ${c.name}`, `Un vídeo aprobado de «${c.name}» sigue sin publicarse (plazo: ${due}). Le hemos recordado al creador que lo publique.`, { label: "Ver la campaña", href: `${siteUrl()}/app/artista/campanas/${c.id}?t=videos` }))))));
      if (!email) return orgDone;
      const creatorDone = await sendOnce(`${key}:creator`, async () => {
        const r = await sendEmail(
          late
            ? simpleMail(email, `Publica tu vídeo · ${c.name}`, `Tu borrador de «${c.name}» está aprobado pero aún no has pegado el enlace de la publicación (el plazo era el ${due}). Publícalo en tu red y pega el enlace en Mis vídeos.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
            : simpleMail(email, `Publica tu vídeo antes del ${due} · ${c.name}`, `Tu borrador de «${c.name}» está aprobado. Publícalo en tu red con el sound y los hashtags de la campaña y pega el enlace en Mis vídeos antes del ${due}.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` }),
        );
        if (r.ok) sent++;
        return mailDone(r);
      });
      return creatorDone && orgDone;
    });
  }
  return { sent, drafts_checked: apps?.length ?? 0, publications_checked: vids?.length ?? 0 };
}

/** Conciliación diaria de saldos, cargos y cobros. Si algo no cuadra, avisa a los admins (una vez al día). */
export async function reconcile() {
  const { data, error } = await db().rpc("reconciliation_report");
  if (error) throw new Error(error.message);
  const r = data as { ok: boolean; issues: { type: string }[] };
  if (!r.ok) {
    const byType = r.issues.reduce<Record<string, number>>((acc, i) => ({ ...acc, [i.type]: (acc[i.type] ?? 0) + 1 }), {});
    const day = new Date().toISOString().slice(0, 10);
    const admins = adminEmails();
    if (admins.length) await sendOnce(`reconcile:${day}`, async () => {
      const labels: Record<string, string> = {
        payout_amount: "cobros cuyo importe no coincide con sus movimientos",
        payout_paid_earnings: "cobros pagados con movimientos sin marcar como pagados",
        earning_charge: "movimientos cuyo cargo a la organización no cuadra",
        video_unpaid: "vídeos que deberían estar pagados y no lo están",
        org_negative: "organizaciones por debajo de su crédito",
        campaign_overspent: "campañas que han gastado más que su bolsa",
        referral_orphan: "comisiones de referido vivas de movimientos cancelados (corrígelas con un ajuste)",
        payment_incident: "incidencias de la pasarela sin resolver (importes distintos, devoluciones o contracargos)",
      };
      const lines = Object.entries(byType).map(([k, n]) => `${n} ${labels[k] ?? k}`).join("; ");
      return listDone(await sendEmails(admins.map((to) => simpleMail(to, "Conciliación: hay diferencias", `La conciliación diaria ha encontrado: ${lines}. El detalle está en la tabla cron_runs (tarea «conciliacion») y en la consulta reconciliation_report().`, { label: "Ir a Cobros", href: `${siteUrl()}/app/admin/dinero` }))));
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

/** Resumen de saldo pendiente de pago al cierre (para el registro de la ejecución). */
async function pendingBonusSummary() {
  const { data } = await db().from("earnings").select("amount_cents").eq("kind", "bonus").eq("status", "pending");
  const total = (data ?? []).reduce((a, e) => a + e.amount_cents, 0);
  return { pending_bonus: data?.length ?? 0, pending_bonus_eur: formatMoney(total) };
}

export const CRON_JOBS: Record<string, () => Promise<Record<string, unknown>>> = {
  /** Diario: views de los vídeos publicados (Apify). */
  views: () => measurePublishedVideos(),
  /**
   * Diario: primero paga las publicaciones verificadas que esperaban saldo de la organización (abono al publicar) y
   * después verifica los enlaces pegados que siguen pendientes. Los errores de las dos partes suman en `errors`.
   */
  publicaciones: async () => {
    // Las dos partes comparten la hora límite, contada desde el inicio de la tarea (maxDuration = 300 s).
    const deadline = Date.now() + 240_000;
    const pay = await payPendingPublications({ deadline });
    const r = await verifyPendingPublications({ deadline });
    return { ...r, pending_payments: pay, errors: r.errors + pay.errors };
  },
  /** Diario, después de medir: bonus a 30 días. */
  bonus: async () => ({ ...(await evaluateBonuses()), ...(await pendingBonusSummary()) }),
  /**
   * Diario: avisos de plazos y, además (#F2, #F3), termina las campañas con la fecha de fin pasada y caduca los vídeos
   * aprobados sin publicar 7 días después de su plazo de publicación (liberando lo comprometido en la bolsa).
   */
  plazos: async () => ({ ...(await finishDueCampaigns()), ...(await expireUnpublishedApprovals(7)), ...(await deadlineNotices()) }),
  /**
   * Diario: caduca los pedidos de recarga abandonados (#339), concilia saldos y cobros, guarda la foto del ranking al
   * cerrar cada trimestre y revisa que las demás tareas se ejecuten (#313).
   */
  conciliacion: async () => {
    // Antes de conciliar se reintentan los pagos de publicaciones que esperaban saldo (así no salen como diferencia si ya hay saldo).
    const pay = await payPendingPublications();
    return { ...(await expireTopUps()), pending_payments: pay, errors: pay.errors, ...(await reconcile()), ranking: await snapshotPreviousQuarter(), cron: await alertCronProblems() };
  },
  /** Diario: limpieza de archivos abandonados del bucket privado (#312). */
  limpieza: () => cleanPrivateStorage(),
};
