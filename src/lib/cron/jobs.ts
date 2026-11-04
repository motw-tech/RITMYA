import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminEmails, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { evaluateBonuses, measurePublishedVideos, payPendingPublications, verifyPendingPublications } from "@/lib/views";
import { snapshotPreviousQuarter } from "@/lib/ranking";
import { claimNotice } from "@/lib/cron/run";
import { alertCronProblems } from "@/lib/cron/status";
import { reportError } from "@/lib/db";
import { todayMadrid } from "@/lib/creator/rules";

/**
 * Tareas programadas (#222). Todas son idempotentes: se pueden relanzar sin duplicar dinero ni avisos.
 * Lo que depende del flujo de campaña en espera (#288) — aprobaciones automáticas, bajas o cierres por plazo —
 * NO se hace: solo se avisa.
 */

const db = () => createAdminClient();
const HOUR = 3_600_000;

async function userEmail(id: string): Promise<string | null> {
  const { data } = await db().auth.admin.getUserById(id);
  return data?.user?.email ?? null;
}

async function orgEmails(orgId: string): Promise<string[]> {
  const { data } = await db().from("organization_members").select("email").eq("org_id", orgId).eq("status", "active");
  return (data ?? []).map((m) => m.email).filter(Boolean);
}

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
  const { data: withVideo, error: withVideoError } = appIds.length ? await admin.from("campaign_videos").select("application_id").in("application_id", appIds).not("status", "in", "(rejected,cancelled)") : { data: [] as { application_id: string | null }[], error: null };
  if (withVideoError) throw new Error(withVideoError.message);
  const has = new Set((withVideo ?? []).map((v) => v.application_id));
  const campaignIds = [...new Set((apps ?? []).map((a) => a.campaign_id))];
  const { data: camps } = campaignIds.length ? await admin.from("campaigns").select("id, name, org_id, status, end_date").in("id", campaignIds) : { data: [] as { id: string; name: string; org_id: string; status: string; end_date: string | null }[] };
  for (const a of apps ?? []) {
    const c = camps?.find((x) => x.id === a.campaign_id);
    if (!c || has.has(a.id) || !["approved", "active"].includes(c.status) || !a.deadline_at) continue;
    const late = new Date(a.deadline_at).getTime() < now;
    if (!(await claimNotice(`${late ? "draft-late" : "draft-24h"}:${a.id}`))) continue;
    // Campaña ya terminada (end_date pasada): submit_video no admite el borrador, así que no se le pide subirlo (D1-4).
    const ended = !!c.end_date && c.end_date < todayMadrid();
    const email = ended ? null : await userEmail(a.creator_id);
    if (email) {
      await sendEmail(
        late
          ? simpleMail(email, `Plazo vencido · ${c.name}`, `El plazo para subir tu borrador en «${c.name}» terminó el ${when(a.deadline_at)}. Súbelo cuanto antes desde Mis vídeos o escríbenos si tienes algún problema.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
          : simpleMail(email, `Te quedan menos de 24 h · ${c.name}`, `Recuerda: tienes hasta el ${when(a.deadline_at)} para subir el borrador de tu vídeo en «${c.name}».`, { label: "Subir mi vídeo", href: `${siteUrl()}/app/creador/videos` }),
      );
      sent++;
    }
    if (late) {
      for (const to of await orgEmails(c.org_id)) await sendEmail(simpleMail(to, `Un creador no ha entregado a tiempo · ${c.name}`, `Un creador de «${c.name}» no ha subido su borrador en el plazo (${when(a.deadline_at)}). Puedes darle un aviso o de baja desde la pestaña Creadores.`, { label: "Ver la campaña", href: `${siteUrl()}/app/artista/campanas/${c.id}?t=creadores` }));
    }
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
    if (!(await claimNotice(`${late ? "pub-late" : "pub-24h"}:${v.id}`))) continue;
    const email = await userEmail(v.creator_id);
    if (email) {
      await sendEmail(
        late
          ? simpleMail(email, `Publica tu vídeo · ${c.name}`, `Tu borrador de «${c.name}» está aprobado pero aún no has pegado el enlace de la publicación (el plazo era el ${when(v.publish_deadline_at)}). Publícalo en tu red y pega el enlace en Mis vídeos.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
          : simpleMail(email, `Publica tu vídeo antes del ${when(v.publish_deadline_at)} · ${c.name}`, `Tu borrador de «${c.name}» está aprobado. Publícalo en tu red con el sound y los hashtags de la campaña y pega el enlace en Mis vídeos antes del ${when(v.publish_deadline_at)}.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` }),
      );
      sent++;
    }
    if (late) {
      for (const to of await orgEmails(c.org_id)) await sendEmail(simpleMail(to, `Vídeo aprobado sin publicar · ${c.name}`, `Un vídeo aprobado de «${c.name}» sigue sin publicarse (plazo: ${when(v.publish_deadline_at)}). Le hemos recordado al creador que lo publique.`, { label: "Ver la campaña", href: `${siteUrl()}/app/artista/campanas/${c.id}?t=videos` }));
    }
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
    if (admins.length && (await claimNotice(`reconcile:${day}`, byType))) {
      const labels: Record<string, string> = {
        payout_amount: "cobros cuyo importe no coincide con sus movimientos",
        payout_paid_earnings: "cobros pagados con movimientos sin marcar como pagados",
        earning_charge: "movimientos cuyo cargo a la organización no cuadra",
        video_unpaid: "vídeos que deberían estar pagados y no lo están",
        org_negative: "organizaciones por debajo de su crédito",
        campaign_overspent: "campañas que han gastado más que su bolsa",
        payment_incident: "incidencias de la pasarela sin resolver (importes distintos, devoluciones o contracargos)",
      };
      const lines = Object.entries(byType).map(([k, n]) => `${n} ${labels[k] ?? k}`).join("; ");
      for (const to of admins) await sendEmail(simpleMail(to, "Conciliación: hay diferencias", `La conciliación diaria ha encontrado: ${lines}. El detalle está en la tabla cron_runs (tarea «conciliacion») y en la consulta reconciliation_report().`, { label: "Ir a Cobros", href: `${siteUrl()}/app/admin/dinero` }));
    }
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
 * abandonadas) y borradores rechazados o sustituidos hace más de 90 días. Nunca toca vídeos aprobados ni facturas.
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
    // Los borradores antiguos se quedan sin archivo (el registro se conserva).
    const ids = chunk.filter((r) => r.reason === "old_version" && r.video_id).map((r) => r.video_id as string);
    if (ids.length) {
      const { error: u } = await admin.from("campaign_videos").update({ file_path: null }).in("id", ids).in("status", ["rejected", "replaced"]);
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
    const pay = await payPendingPublications();
    const r = await verifyPendingPublications();
    return { ...r, pending_payments: pay, errors: r.errors + pay.errors };
  },
  /** Diario, después de medir: bonus a 30 días. */
  bonus: async () => ({ ...(await evaluateBonuses()), ...(await pendingBonusSummary()) }),
  /** Diario: avisos de plazos (solo avisos; sin acciones automáticas hasta decidir #288). */
  plazos: () => deadlineNotices(),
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
