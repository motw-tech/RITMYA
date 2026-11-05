import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, mailDone, sendEmail, sendEmails, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { sendOnce } from "@/lib/cron/run";
import { notifyOrg, userEmail } from "@/lib/notify";
import { fetchAll } from "@/lib/paginate";
import { placeLabel } from "@/lib/prizes";

/**
 * Reparto de la bolsa de premios (tarea diaria «bonus», después de medir). El dinero lo mueve SQL
 * (settle_campaign_prizes, en una transacción y sin repetir); aquí se recorren las campañas cerradas pendientes y se
 * avisa una sola vez (sendOnce) a los premiados, a la organización y, si hace falta, a Viralizamos.
 */

const db = () => createAdminClient();
const listDone = (r: { sent: number; total: number; skipped: number }) => !r.total || r.sent > 0 || r.skipped === r.total;

type Winner = { rank: number; creator_id: string; name: string; cents: number; views: number };
type SettleResult = {
  result: "settled" | "released" | "waiting" | "no_balance" | "already" | "no_pool" | "open";
  reason?: string;
  first?: boolean;
  name?: string;
  org_id?: string;
  awarded_cents?: number;
  released_cents?: number;
  cents?: number;
  balance_cents?: number;
  winners?: Winner[];
  unmeasured?: number;
  cancelled?: boolean;
};

export async function settlePrizes(opts: { deadline?: number } = {}) {
  const deadline = opts.deadline ?? Date.now() + 240_000;
  const admin = db();
  const due = await fetchAll((from, to) => admin.rpc("prize_campaigns_due").range(from, to));
  const counts: Record<string, number> = {};
  let errors = 0;
  let deferred = 0;
  for (const c of due) {
    if (Date.now() > deadline - 15_000) {
      deferred++;
      continue;
    }
    const { data, error } = await admin.rpc("settle_campaign_prizes", { p_campaign: c.id });
    if (error) {
      errors++;
      reportError("settle_campaign_prizes", error, { campaign: c.id });
      continue;
    }
    const r = data as unknown as SettleResult;
    counts[`prizes_${r.result}`] = (counts[`prizes_${r.result}`] ?? 0) + 1;
    try {
      if (r.result === "settled") await notifySettled(c.id, r);
      else if (r.result === "no_balance" && r.first) await sendOnce(`prizes-no-balance:${c.id}`, () => notifyNoBalance(c.id, r));
    } catch (e) {
      // El reparto ya está hecho: un aviso que falla no deshace nada (sendOnce lo reintenta en la siguiente pasada).
      errors++;
      reportError("aviso de premios", e, { campaign: c.id });
    }
  }
  // Vídeos sin su medida de 7 días (sin ella no puntúan): aviso a Viralizamos una vez por vídeo.
  let unmeasured = 0;
  const { data: missing, error: missErr } = await admin.rpc("admin_prize_unmeasured", { p_limit: 200 });
  if (missErr) {
    errors++;
    reportError("admin_prize_unmeasured", missErr);
  } else {
    unmeasured = missing?.length ?? 0;
    for (const v of missing ?? []) {
      if (Date.now() > deadline - 10_000) break;
      await sendOnce(`prize-unmeasured:${v.id}`, () => notifyUnmeasured(v.campaign_id, v.id));
    }
  }
  return { prize_campaigns: due.length, prize_deferred: deferred, prize_errors: errors, prize_unmeasured: unmeasured, ...counts };
}

/** Premios repartidos: email a cada premiado y aviso (panel + email) a la organización, cada uno una sola vez. */
async function notifySettled(campaignId: string, r: SettleResult): Promise<void> {
  const name = r.name ?? "la campaña";
  const winners = r.winners ?? [];
  for (const w of winners) {
    await sendOnce(`prize:${campaignId}:${w.creator_id}`, async () => {
      const email = await userEmail(w.creator_id);
      if (!email) return true;
      return mailDone(
        await sendEmail(
          simpleMail(email, `¡Premio de la bolsa! ${placeLabel(w.rank)} puesto · ${name}`, `Tu mejor vídeo en «${name}» ha quedado ${placeLabel(w.rank)} en el ranking de la campaña (${formatNumber(w.views)} views a los 7 días de publicarlo, frente a tu media). Tienes ${formatMoney(w.cents)} de premio disponibles en Mi dinero.`, { label: "Ver mi dinero", href: `${siteUrl()}/app/creador/dinero` }),
        ),
      );
    });
  }
  if (!r.org_id) return;
  const orgId = r.org_id;
  await sendOnce(`prizes-org:${campaignId}`, async () => {
    const list = winners.map((w) => `${placeLabel(w.rank)} ${w.name} (${formatMoney(w.cents)})`).join(", ");
    const released = r.released_cents ?? 0;
    const text = winners.length
      ? `Hemos repartido la bolsa de premios de «${name}»: ${list}. Total ${formatMoney(r.awarded_cents ?? 0)}, cargado desde lo reservado.${released > 0 ? ` Lo no adjudicado (${formatMoney(released)}) vuelve a vuestro saldo libre.` : ""}`
      : `La bolsa de premios de «${name}» se ha cerrado sin premiados (ningún vídeo publicado, verificado y con su medida de 7 días). Los ${formatMoney(released)} reservados vuelven a vuestro saldo libre.`;
    await notifyOrg(orgId, `Premios repartidos · ${name}`, text, `/app/artista/campanas/${campaignId}`, { kind: "charge", wait: true });
    return true;
  });
}

/** Sin saldo para los premios: aviso a Viralizamos y a los responsables (la primera vez; se reintenta a diario). */
async function notifyNoBalance(campaignId: string, r: SettleResult): Promise<boolean> {
  const name = r.name ?? "la campaña";
  const text = `Los premios de la bolsa de «${name}» suman ${formatMoney(r.cents ?? 0)}, pero el saldo de la organización (${formatMoney(r.balance_cents ?? 0)}) no llega. Se reparten en cuanto haya saldo.`;
  const admins = await sendOnce(`prizes-no-balance:${campaignId}:admins`, async () => listDone(await sendEmails((await adminRecipients()).map((to) => simpleMail(to, `Premios sin saldo · ${name}`, text, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${campaignId}` })))));
  const org = !r.org_id || (await sendOnce(`prizes-no-balance:${campaignId}:org`, async () => {
    await notifyOrg(r.org_id!, `Premios pendientes de saldo · ${name}`, `${text} Añade saldo para que los creadores los reciban.`, `/app/artista/dinero?org=${r.org_id}`, { kind: "budget", onlyOwners: true, wait: true });
    return true;
  }));
  return admins && org;
}

/** Vídeo sin su medida de 7 días: aviso a Viralizamos para que anote las views a mano (si no, no puntúa). */
async function notifyUnmeasured(campaignId: string, videoId: string): Promise<boolean> {
  const { data: c, error } = await db().from("campaigns").select("id, name").eq("id", campaignId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return true;
  return listDone(await sendEmails((await adminRecipients()).map((to) => simpleMail(to, `Vídeo sin medir para la bolsa de premios · ${c.name}`, `Un vídeo de «${c.name}» lleva más de 7 días publicado y no tenemos su medida de views. Sin ella no puntúa en la bolsa de premios: anota las views a mano en la campaña antes de que se repartan. Vídeo ${videoId}.`, { label: "Anotar views", href: `${siteUrl()}/app/admin/campanas/${c.id}` }))));
}
