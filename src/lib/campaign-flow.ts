import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { deliveryLabel, split } from "@/lib/economics";
import type { Json } from "@/lib/database.types";

/**
 * Lógica compartida de campañas (la usan el admin y el equipo de la organización):
 * negociación de precio por vídeo y revisión de vídeos con cobro automático.
 */

const site = () => process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";

async function log(actorId: string, action: string, objectType: string, objectId: string, details?: Record<string, unknown>) {
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: objectType, object_id: objectId, details: (details ?? null) as Json });
}

async function creatorEmail(id: string) {
  const admin = createAdminClient();
  const [{ data: u }, { data: c }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("creators").select("display_name").eq("user_id", id).maybeSingle()]);
  return { email: u?.user?.email ?? null, name: c?.display_name ?? "creador" };
}

export async function notifyOrg(orgId: string, subject: string, text: string, href: string) {
  const admin = createAdminClient();
  const { data: members } = await admin.from("organization_members").select("email, full_name").eq("org_id", orgId).eq("status", "active");
  for (const m of members ?? []) await sendEmail(simpleMail(m.email, subject, `Hola ${m.full_name ?? ""}, ${text}`, { label: "Ver en mi panel", href }));
}

export type Decision = { action: "accept" } | { action: "counter"; counter_cents: number; note?: string } | { action: "reject"; note?: string };

/** Acepta, contraoferta o rechaza la propuesta de un creador. `by` = "org" | "admin". */
export async function decideApplication(actorId: string, by: "org" | "admin", appId: string, d: Decision): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("*").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "Propuesta no encontrada." };
  const { data: c } = await admin.from("campaigns").select("id, name, org_id, status, max_creators").eq("id", app.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  if (app.status === "accepted" && d.action !== "reject") return { ok: false, error: "Ya está dentro." };
  if ((app.status === "removed" || app.status === "withdrawn" || app.status === "rejected") && d.action !== "reject") return { ok: false, error: "Esta propuesta está cerrada (baja, retirada o rechazada). El creador tendría que volver a proponer." };
  const now = new Date().toISOString();
  const { email } = await creatorEmail(app.creator_id);
  const href = `${site()}/app/creador/campanas`;

  if (d.action === "accept") {
    const price = app.status === "countered" ? app.counter_cents : app.proposed_cents;
    if (!price) return { ok: false, error: "No hay precio que aceptar." };
    if (c.max_creators) {
      const { count } = await admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "accepted");
      if ((count ?? 0) >= c.max_creators) return { ok: false, error: `La campaña ya tiene ${c.max_creators} creadores (el máximo).` };
    }
    const { data: cd } = await admin.from("campaigns").select("delivery_days").eq("id", c.id).maybeSingle();
    const deadline = new Date(Date.now() + (cd?.delivery_days ?? 7) * 86400000).toISOString();
    const { error } = await admin.from("campaign_applications").update({ status: "accepted", agreed_cents: price, decided_by: actorId, decided_at: now, deadline_at: deadline }).eq("id", appId);
    if (error) return { ok: false, error: error.message };
    if (c.status === "approved") await admin.from("campaigns").update({ status: "active", updated_at: now }).eq("id", c.id);
    await log(actorId, `application.accepted_by_${by}`, "campaign", c.id, { application: appId, price });
    if (email) await sendEmail(simpleMail(email, `¡Estás dentro! ${c.name}`, `Han aceptado tu propuesta de ${(price / 100).toFixed(0)} € por vídeo en «${c.name}». Tienes ${deliveryLabel(cd?.delivery_days ?? 7)} para subir tu primer vídeo desde Mis vídeos.`, { label: "Subir mi vídeo", href: `${site()}/app/creador/videos` }));
    return { ok: true };
  }
  if (d.action === "counter") {
    if (!d.counter_cents || d.counter_cents < 100) return { ok: false, error: "Indica la contraoferta en euros." };
    const { error } = await admin.from("campaign_applications").update({ status: "countered", counter_cents: d.counter_cents, counter_note: d.note || null, decided_by: actorId, decided_at: now }).eq("id", appId);
    if (error) return { ok: false, error: error.message };
    await log(actorId, `application.countered_by_${by}`, "campaign", c.id, { application: appId, counter: d.counter_cents });
    if (email) await sendEmail(simpleMail(email, `Contraoferta en ${c.name}`, `Te proponen ${(d.counter_cents / 100).toFixed(0)} € por vídeo en «${c.name}»${d.note ? ` (${d.note})` : ""}. Entra para aceptarla o enviar otra propuesta.`, { label: "Responder", href }));
    return { ok: true };
  }
  const { error } = await admin.from("campaign_applications").update({ status: "rejected", counter_note: d.note || null, decided_by: actorId, decided_at: now }).eq("id", appId);
  if (error) return { ok: false, error: error.message };
  await log(actorId, `application.rejected_by_${by}`, "campaign", c.id, { application: appId });
  if (email) await sendEmail(simpleMail(email, `Campaña ${c.name}: esta vez no`, `Gracias por tu propuesta en «${c.name}». Esta vez han elegido otros perfiles. Sigue atento: hay campañas nuevas cada semana.`, { label: "Ver campañas", href }));
  return { ok: true };
}

/** Aprueba, pide cambios o rechaza un vídeo. Al aprobar: movimiento al creador + cargo a la bolsa de la organización. */
export async function reviewVideo(actorId: string, by: "org" | "admin", videoId: string, status: "approved" | "changes_requested" | "rejected", comment?: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const admin = createAdminClient();
  const { data: v } = await admin.from("campaign_videos").select("*").eq("id", videoId).maybeSingle();
  if (!v) return { ok: false, error: "Vídeo no encontrado." };
  if (v.status === "approved") return { ok: false, error: "Este vídeo ya está aprobado y pagado." };
  const { data: c } = await admin.from("campaigns").select("*").eq("id", v.campaign_id).maybeSingle();
  if (!c) return { ok: false, error: "Campaña no encontrada." };
  const now = new Date().toISOString();
  const { email, name } = await creatorEmail(v.creator_id);
  let info = "";

  if (status === "approved") {
    const { data: app } = v.application_id ? await admin.from("campaign_applications").select("agreed_cents").eq("id", v.application_id).maybeSingle() : { data: null };
    const price = app?.agreed_cents ?? v.price_cents;
    if (!price) return { ok: false, error: "Este creador no tiene precio acordado en la campaña." };
    const sp = split(price, Number(v.creator_pct ?? c.creator_pct), Number(v.platform_pct ?? c.platform_pct));
    // Bolsa suficiente
    const { data: spent } = await admin.from("org_transactions").select("amount_cents").eq("campaign_id", c.id).eq("kind", "charge");
    const spentCents = (spent ?? []).reduce((a, t) => a + Math.abs(t.amount_cents), 0);
    if (c.budget_cents != null && spentCents + sp.artist_total_cents > c.budget_cents) {
      return { ok: false, error: `No queda bolsa suficiente: quedan ${((c.budget_cents - spentCents) / 100).toFixed(2)} € y este vídeo cuesta ${(sp.artist_total_cents / 100).toFixed(2)} €. Amplía el presupuesto o rechaza el vídeo.` };
    }
    const { data: earning, error: e1 } = await admin
      .from("earnings")
      .insert({ creator_id: v.creator_id, kind: "video", campaign_name: c.name, sound: c.song_title ? `${c.artist_name ?? ""} – ${c.song_title}`.trim() : null, description: `Vídeo aprobado · ${(price / 100).toFixed(2)} €`, amount_cents: sp.creator_net_cents, status: "available", available_at: now, video_id: v.id, created_by: actorId })
      .select("id")
      .single();
    if (e1 || !earning) return { ok: false, error: e1?.message ?? "No se pudo crear el movimiento" };
    await admin.from("org_transactions").insert({ org_id: c.org_id, kind: "charge", amount_cents: -sp.artist_total_cents, reason: sp.artist_fee_cents ? `Vídeo aprobado de ${name} · ${(price / 100).toFixed(2)} € + ${sp.platform_pct} % Viralizamos` : `Vídeo aprobado de ${name}`, campaign_id: c.id, video_id: v.id, created_by: actorId });
    await admin.from("organizations").update({ balance_cents: (await orgBalance(c.org_id)), updated_at: now }).eq("id", c.org_id);
    const { error } = await admin.from("campaign_videos").update({ status: "approved", org_comment: comment || null, decided_by: actorId, decided_at: now, price_cents: price, creator_pct: sp.creator_pct, platform_pct: sp.platform_pct, earning_id: earning.id, updated_at: now }).eq("id", v.id);
    if (error) return { ok: false, error: error.message };
    // Referido (un solo nivel)
    const { data: cr } = await admin.from("creators").select("referred_by, display_name").eq("user_id", v.creator_id).maybeSingle();
    if (cr?.referred_by) {
      const { getCommissions } = await import("@/lib/config");
      const com = await getCommissions();
      const { data: previous } = await admin.from("earnings").select("campaign_name").eq("creator_id", v.creator_id).eq("kind", "video").neq("id", earning.id).neq("status", "cancelled");
      const other = new Set((previous ?? []).map((e) => e.campaign_name).filter((n) => n && n !== c.name));
      const pct = other.size === 0 ? com.referral_first_pct : com.referral_lifetime_pct;
      const refCents = Math.round((sp.creator_net_cents * pct) / 100);
      if (refCents > 0) await admin.from("earnings").insert({ creator_id: cr.referred_by, kind: "referral", amount_cents: refCents, campaign_name: c.name, description: `${pct} % de ${cr.display_name ?? "tu invitado"} (${other.size === 0 ? "primera campaña" : "de por vida"})`, status: "available", available_at: now, source_creator_id: v.creator_id, created_by: actorId });
    }
    await log(actorId, `video.approved_by_${by}`, "campaign", c.id, { video: v.id, price, creator_net: sp.creator_net_cents, artist_total: sp.artist_total_cents });
    info = sp.artist_fee_cents ? `El creador recibe ${(sp.creator_net_cents / 100).toFixed(2)} € y se cargan ${(sp.artist_total_cents / 100).toFixed(2)} € a la bolsa.` : `${(price / 100).toFixed(2)} € al creador, descontados de la bolsa.`;
    if (email) await sendEmail(simpleMail(email, `Vídeo aprobado · ${c.name}`, `Tu vídeo en «${c.name}» está aprobado. Tienes ${(sp.creator_net_cents / 100).toFixed(2)} € nuevos disponibles en Mi dinero.${comment ? ` Comentario: ${comment}` : ""}`, { label: "Ver mi dinero", href: `${site()}/app/creador/dinero` }));
    return { ok: true, info };
  }

  const { error } = await admin.from("campaign_videos").update({ status, org_comment: comment || null, decided_by: actorId, decided_at: now, updated_at: now }).eq("id", v.id);
  if (error) return { ok: false, error: error.message };
  await log(actorId, `video.${status}_by_${by}`, "campaign", c.id, { video: v.id, comment });
  if (email) {
    await sendEmail(
      status === "changes_requested"
        ? simpleMail(email, `Cambios en tu vídeo · ${c.name}`, `Piden cambios en tu vídeo de «${c.name}»${comment ? `: ${comment}` : ""}. Súbelo de nuevo desde Mis vídeos cuando lo tengas.`, { label: "Mis vídeos", href: `${site()}/app/creador/videos` })
        : simpleMail(email, `Vídeo no aprobado · ${c.name}`, `No han aprobado tu vídeo de «${c.name}»${comment ? `: ${comment}` : ""}. Puedes grabar otro distinto y subirlo.`, { label: "Mis vídeos", href: `${site()}/app/creador/videos` }),
    );
  }
  return { ok: true };
}

/** Saldo de una organización = suma de sus movimientos. */
export async function orgBalance(orgId: string): Promise<number> {
  const admin = createAdminClient();
  const { data } = await admin.from("org_transactions").select("amount_cents").eq("org_id", orgId);
  return (data ?? []).reduce((a, t) => a + t.amount_cents, 0);
}

/** Gasto comprometido y realizado de una campaña (en lo que paga el artista). */
export async function campaignSpend(campaignId: string, platformPct: number) {
  const admin = createAdminClient();
  const [{ data: charges }, { data: accepted }] = await Promise.all([
    admin.from("org_transactions").select("amount_cents").eq("campaign_id", campaignId).eq("kind", "charge"),
    admin.from("campaign_applications").select("agreed_cents").eq("campaign_id", campaignId).eq("status", "accepted"),
  ]);
  const spent = (charges ?? []).reduce((a, t) => a + Math.abs(t.amount_cents), 0);
  const committedPerVideo = (accepted ?? []).reduce((a, x) => a + split(x.agreed_cents ?? 0, 0, platformPct).artist_total_cents, 0);
  return { spent_cents: spent, committed_per_video_cents: committedPerVideo, accepted: accepted?.length ?? 0 };
}

/** Da de baja a un creador de una campaña (org o admin) con motivo. No toca los vídeos ya aprobados y pagados. */
export async function removeCreatorFromCampaign(actorId: string, by: "org" | "admin", appId: string, reason: string): Promise<{ ok: boolean; error?: string }> {
  const admin = createAdminClient();
  const { data: app } = await admin.from("campaign_applications").select("*").eq("id", appId).maybeSingle();
  if (!app) return { ok: false, error: "No encontrado." };
  const { data: c } = await admin.from("campaigns").select("id, name").eq("id", app.campaign_id).maybeSingle();
  const now = new Date().toISOString();
  const { error } = await admin.from("campaign_applications").update({ status: "removed", counter_note: reason, decided_by: actorId, decided_at: now }).eq("id", appId);
  if (error) return { ok: false, error: error.message };
  await admin.from("campaign_videos").update({ status: "rejected", org_comment: `Baja de la campaña: ${reason}`, updated_at: now }).eq("application_id", appId).in("status", ["submitted", "changes_requested"]);
  await log(actorId, `application.removed_by_${by}`, "campaign", app.campaign_id, { application: appId, reason });
  const { email } = await creatorEmail(app.creator_id);
  if (email && c) await sendEmail(simpleMail(email, `Baja en la campaña ${c.name}`, `Te han dado de baja de «${c.name}». Motivo: ${reason}. Los vídeos ya aprobados se mantienen pagados.`, { label: "Ver campañas", href: `${site()}/app/creador/campanas` }));
  return { ok: true };
}

/** Aviso o penalización a un creador. La penalización (solo admin) resta dinero con motivo. */
export async function issueStrike(actorId: string, by: "org" | "admin", input: { creator_id: string; campaign_id?: string | null; kind: "warning" | "penalty"; reason: string; amount_cents?: number }): Promise<{ ok: boolean; error?: string; count?: number }> {
  const admin = createAdminClient();
  if (input.kind === "penalty" && by !== "admin") return { ok: false, error: "Las penalizaciones económicas solo las pone Viralizamos; tú puedes dar un aviso." };
  let earningId: string | null = null;
  if (input.kind === "penalty") {
    const cents = Math.abs(input.amount_cents ?? 0);
    if (!cents) return { ok: false, error: "Indica el importe de la penalización." };
    const { data: c } = input.campaign_id ? await admin.from("campaigns").select("name").eq("id", input.campaign_id).maybeSingle() : { data: null };
    const { data: e, error } = await admin.from("earnings").insert({ creator_id: input.creator_id, kind: "adjustment", amount_cents: -cents, campaign_name: c?.name ?? null, description: `Penalización: ${input.reason}`, status: "available", available_at: new Date().toISOString(), created_by: actorId }).select("id").single();
    if (error || !e) return { ok: false, error: error?.message ?? "No se pudo aplicar" };
    earningId = e.id;
  }
  const { error } = await admin.from("creator_strikes").insert({ creator_id: input.creator_id, campaign_id: input.campaign_id ?? null, kind: input.kind, reason: input.reason, amount_cents: input.kind === "penalty" ? -Math.abs(input.amount_cents ?? 0) : null, earning_id: earningId, issued_by: actorId, issued_by_role: by });
  if (error) return { ok: false, error: error.message };
  const { count } = await admin.from("creator_strikes").select("id", { count: "exact", head: true }).eq("creator_id", input.creator_id);
  await log(actorId, `strike.${input.kind}_by_${by}`, "creator", input.creator_id, { campaign_id: input.campaign_id, reason: input.reason, count });
  const { email } = await creatorEmail(input.creator_id);
  if (email) {
    const subject = input.kind === "warning" ? `Aviso en Viralizamos (${count} de 3)` : "Penalización aplicada";
    const text = input.kind === "warning"
      ? `Has recibido un aviso: ${input.reason}. Con 3 avisos revisamos tu cuenta y podemos suspenderla. Cumple los plazos y el brief para evitarlo.`
      : `Se ha aplicado una penalización de ${(Math.abs(input.amount_cents ?? 0) / 100).toFixed(2)} € en tu saldo. Motivo: ${input.reason}.`;
    await sendEmail(simpleMail(email, subject, text, { label: "Ver mi cuenta", href: `${site()}/app/creador/cuenta` }));
  }
  if ((count ?? 0) >= 3 && input.kind === "warning") {
    const { adminEmails, contactNotificationMail } = await import("@/lib/email");
    const admins = adminEmails();
    if (admins.length) await sendEmail(contactNotificationMail(admins, { name: "Sistema", email: "noreply@viralizamos.es", kind: "3 avisos", message: `El creador ${input.creator_id} acumula ${count} avisos. Revisa su ficha y decide si suspenderlo.` }));
  }
  return { ok: true, count: count ?? 0 };
}
