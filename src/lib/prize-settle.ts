import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, mailDone, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney, formatNumber } from "@/lib/pricing";
import { reportError, toJson } from "@/lib/db";
import { sendEachOnce, sendOnce } from "@/lib/cron/run";
import { notifyOrg, userEmail } from "@/lib/notify";
import { fetchAll } from "@/lib/paginate";
import { placeLabel } from "@/lib/prizes";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { campaignMoney, orgMoney } from "@/lib/campaign-flow";

/**
 * Reparto de la bolsa de premios (tarea diaria «bonus», después de medir). El dinero lo mueve SQL
 * (settle_campaign_prizes, en una transacción y sin repetir); aquí se recorren las campañas cerradas pendientes y se
 * avisa una sola vez (sendOnce) a los premiados, a la organización y, si hace falta, a Ritmya.
 */

const db = () => createAdminClient();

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
      if (r.result === "settled") {
        // La campaña ya no vuelve a salir en prize_campaigns_due: se apunta el reparto para reintentar los avisos que
        // fallen (auditoría 25/11/2026). Se borra cuando han salido todos.
        const { error: pe } = await admin.from("scheduled_notices").upsert({ key: pendingKey(c.id), pending: true, details: toJson(r) }, { onConflict: "key", ignoreDuplicates: true });
        if (pe) reportError("premios: apuntar avisos pendientes", pe, { campaign: c.id });
        if (await notifySettled(c.id, r)) await clearPending(c.id);
      } else if (r.result === "no_balance") {
        // En cada pasada, no solo la primera (`first`): si el aviso falla, sendOnce libera la reserva y solo se reintenta
        // si se vuelve a pedir. Una vez hecho, sendOnce no lo repite.
        await sendOnce(`prizes-no-balance:${c.id}`, () => notifyNoBalance(c.id, r));
      }
    } catch (e) {
      // El reparto ya está hecho: un aviso que falla no deshace nada (sendOnce lo reintenta en la siguiente pasada).
      errors++;
      reportError("aviso de premios", e, { campaign: c.id });
    }
  }
  // Avisos de repartos anteriores que no salieron (correo caído, función cortada): se reintentan.
  const { data: retry, error: retryErr } = await admin.from("scheduled_notices").select("key, details").like("key", "prizes-pending:%").eq("pending", true).limit(50);
  if (retryErr) {
    errors++;
    reportError("premios: avisos pendientes", retryErr);
  }
  for (const row of retry ?? []) {
    if (Date.now() > deadline - 15_000) break;
    const campaignId = row.key.slice("prizes-pending:".length);
    try {
      if (await notifySettled(campaignId, (row.details ?? {}) as unknown as SettleResult)) await clearPending(campaignId);
    } catch (e) {
      errors++;
      reportError("aviso de premios (reintento)", e, { campaign: campaignId });
    }
  }
  // Vídeos sin medir después del cierre (puntúan con su última medida): aviso a Ritmya una vez por vídeo.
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

const pendingKey = (campaignId: string) => `prizes-pending:${campaignId}`;
async function clearPending(campaignId: string) {
  const { error } = await db().from("scheduled_notices").delete().eq("key", pendingKey(campaignId));
  if (error) reportError("premios: borrar avisos pendientes", error, { campaign: campaignId });
}

/**
 * Premios repartidos: email a cada premiado y aviso (panel + email) a la organización, cada uno una sola vez.
 * Devuelve true cuando han salido todos (si alguno falla, se reintenta en la siguiente pasada sin repetir los demás).
 */
async function notifySettled(campaignId: string, r: SettleResult): Promise<boolean> {
  const name = r.name ?? "la campaña";
  const winners = r.winners ?? [];
  let all = true;
  for (const w of winners) {
    all = (await sendOnce(`prize:${campaignId}:${w.creator_id}`, async () => {
      const email = await userEmail(w.creator_id);
      const title = `¡Premio de la bolsa! ${placeLabel(w.rank)} puesto · ${name}`;
      const body = `Tu mejor vídeo en «${name}» ha quedado ${placeLabel(w.rank)} en el ranking de la campaña (${formatNumber(w.views)} views al cerrar la campaña, frente a tu media). Tienes ${formatMoney(w.cents)} de premio disponibles en Mi cartera.`;
      // Sin email válido también se entera (B6 de la auditoría final): aviso en su panel y en el móvil.
      if (!email) {
        await addCreatorNotice(w.creator_id, { title, body, href: "/app/creador/dinero" });
        await pushCreatorNotice(w.creator_id, { title, body, href: "/app/creador/dinero" });
        return true;
      }
      const done = mailDone(await sendEmail(simpleMail(email, title, body, { label: "Ver mi cartera", href: `${siteUrl()}/app/creador/dinero` })));
      if (done) await addCreatorNotice(w.creator_id, { title, body, href: "/app/creador/dinero" });
      return done;
    })) && all;
  }
  if (!r.org_id) return all;
  const orgId = r.org_id;
  const org = await sendOnce(`prizes-org:${campaignId}`, async () => {
    // A la organización, en bruto con el % de la campaña (62,50 € por 50 € a los creadores con un 20 %), como el informe,
    // la barra y Saldo y facturas; antes salían en neto (auditoría post-Joan).
    const money = await campaignMoney(campaignId, orgId);
    const list = winners.map((w) => `${placeLabel(w.rank)} ${w.name} (${money(w.cents)})`).join(", ");
    const released = r.released_cents ?? 0;
    const text = winners.length
      ? `Hemos repartido la bolsa de premios de «${name}»: ${list}. Total ${money(r.awarded_cents ?? 0)}, cargado desde lo reservado.${released > 0 ? ` Lo no adjudicado (${money(released)}) vuelve a vuestro saldo libre.` : ""}`
      : `La bolsa de premios de «${name}» se ha cerrado sin premiados (ningún vídeo publicado y verificado). Los ${money(released)} reservados vuelven a vuestro saldo libre.`;
    await notifyOrg(orgId, `Premios repartidos · ${name}`, text, `/app/artista/campanas/${campaignId}`, { kind: "charge", wait: true });
    return true;
  });
  return all && org;
}

/** Sin saldo para los premios: aviso a Ritmya y a los responsables (la primera vez; se reintenta a diario). */
async function notifyNoBalance(campaignId: string, r: SettleResult): Promise<boolean> {
  const name = r.name ?? "la campaña";
  const text = `Los premios de la campaña «${name}» suman ${formatMoney(r.cents ?? 0)}, pero el saldo de la organización (${formatMoney(r.balance_cents ?? 0)}) no llega. Se reparten en cuanto haya saldo.`;
  const admins = await sendOnce(`prizes-no-balance:${campaignId}:admins`, async () => await sendEachOnce(`prizes-no-balance:${campaignId}:admins:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Premios sin saldo · ${name}`, text, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${campaignId}` }))));
  const org = !r.org_id || (await sendOnce(`prizes-no-balance:${campaignId}:org`, async () => {
    // A la organización, su saldo como lo ve en el panel (con su % de servicio dentro) y los premios con el % de la
    // campaña, como en el resto de su panel (auditoría post-Joan).
    const orgBalance = (await orgMoney(r.org_id!))(r.balance_cents ?? 0);
    const prizes = (await campaignMoney(campaignId, r.org_id!))(r.cents ?? 0);
    const orgText = `Los premios de la campaña «${name}» suman ${prizes}, pero vuestro saldo (${orgBalance}) no llega. Se reparten en cuanto haya saldo.`;
    await notifyOrg(r.org_id!, `Premios pendientes de saldo · ${name}`, `${orgText} Añade saldo para que los creadores los reciban.`, `/app/artista/dinero?org=${r.org_id}`, { kind: "budget", onlyOwners: true, wait: true });
    return true;
  }));
  return admins && org;
}

/** Vídeo sin medir después del cierre: aviso a Ritmya para que anote las views a mano (si no, puntúa con su última medida). */
async function notifyUnmeasured(campaignId: string, videoId: string): Promise<boolean> {
  const { data: c, error } = await db().from("campaigns").select("id, name").eq("id", campaignId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!c) return true;
  return await sendEachOnce(`prize-unmeasured:${videoId}:mail`, (await adminRecipients()).map((to) => simpleMail(to, `Vídeo sin medir para la bolsa de premios · ${c.name}`, `La campaña «${c.name}» ha terminado y no hemos podido medir las views de un vídeo después del cierre. Si no las anotas a mano en la campaña, puntúa en la bolsa de premios con su última medida. Vídeo ${videoId}.`, { label: "Anotar views", href: `${siteUrl()}/app/admin/campanas/${c.id}` })));
}
