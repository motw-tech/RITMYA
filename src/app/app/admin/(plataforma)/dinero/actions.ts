"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions } from "@/lib/config";
import { sendEmail, simpleMail } from "@/lib/email";
import type { Json } from "@/lib/database.types";

export interface AdminState {
  ok?: boolean;
  error?: string;
  info?: string;
}

async function log(actorId: string, action: string, objectType: string, objectId: string, details?: Record<string, unknown>) {
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: objectType, object_id: objectId, details: (details ?? null) as Json });
}

async function creatorEmail(id: string) {
  const admin = createAdminClient();
  const [{ data: u }, { data: p }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("profiles").select("full_name").eq("id", id).maybeSingle()]);
  return { email: u?.user?.email ?? null, name: p?.full_name ?? "creador" };
}

/* ---------- Movimientos (ganancias) ---------- */
const earningSchema = z.object({
  creator_id: z.string().uuid(),
  kind: z.enum(["video", "bonus", "adjustment"]),
  amount_eur: z.coerce.number().min(-10000).max(10000),
  campaign_name: z.string().trim().max(120).optional(),
  sound: z.string().trim().max(120).optional(),
  description: z.string().trim().max(300).optional(),
  status: z.enum(["pending", "available"]).default("available"),
});

/** Añade un movimiento y, si el creador tiene padrino, genera su comisión de referido (un solo nivel). */
export async function addEarning(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = earningSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const d = p.data;
  const cents = Math.round(d.amount_eur * 100);
  if (!cents) return { error: "El importe no puede ser 0." };
  if (d.kind === "adjustment" && !d.description) return { error: "Escribe el motivo del ajuste: el creador lo verá en sus movimientos." };
  const admin = createAdminClient();
  const { data: row, error } = await admin
    .from("earnings")
    .insert({ creator_id: d.creator_id, kind: d.kind, amount_cents: cents, campaign_name: d.campaign_name || null, sound: d.sound || null, description: d.description || null, status: d.status, available_at: d.status === "available" ? new Date().toISOString() : null, created_by: s.userId })
    .select("id")
    .single();
  if (error || !row) return { error: error?.message ?? "No se pudo guardar" };
  await log(s.userId, "earning.add", "earning", row.id, { creator_id: d.creator_id, kind: d.kind, cents });

  let info = "";
  if ((d.kind === "video" || d.kind === "bonus") && cents > 0) {
    const { data: creator } = await admin.from("creators").select("referred_by, display_name").eq("user_id", d.creator_id).maybeSingle();
    if (creator?.referred_by) {
      const c = await getCommissions();
      // ¿Es su primera campaña? Primera = aún no tenía ningún movimiento de vídeo/bonus de otra campaña.
      const { data: previous } = await admin.from("earnings").select("campaign_name").eq("creator_id", d.creator_id).in("kind", ["video", "bonus"]).neq("id", row.id).neq("status", "cancelled");
      const otherCampaigns = new Set((previous ?? []).map((e) => e.campaign_name ?? "").filter((n) => n && n !== (d.campaign_name ?? "")));
      const isFirst = otherCampaigns.size === 0;
      const pct = isFirst ? c.referral_first_pct : c.referral_lifetime_pct;
      const refCents = Math.round((cents * pct) / 100);
      if (refCents > 0) {
        await admin.from("earnings").insert({
          creator_id: creator.referred_by,
          kind: "referral",
          amount_cents: refCents,
          campaign_name: d.campaign_name || null,
          description: `${pct} % de ${creator.display_name ?? "tu invitado"} (${isFirst ? "primera campaña" : "de por vida"})`,
          status: d.status,
          available_at: d.status === "available" ? new Date().toISOString() : null,
          source_creator_id: d.creator_id,
          created_by: s.userId,
        });
        info = `Comisión de referido generada: ${(refCents / 100).toFixed(2)} € (${pct} %).`;
      }
    }
  }
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Movimiento guardado. ${info}` };
}

export async function setEarningStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), status: z.enum(["pending", "available", "cancelled"]), creator_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("earnings").update({ status: p.data.status, available_at: p.data.status === "available" ? new Date().toISOString() : null }).eq("id", p.data.id).is("payout_id", null);
  if (error) return { error: error.message };
  await log(s.userId, `earning.${p.data.status}`, "earning", p.data.id);
  revalidatePath(`/app/admin/creadores/${p.data.creator_id}`);
  revalidatePath("/app/admin/dinero");
  return { ok: true };
}

/* ---------- Cobros ---------- */
export async function setPayoutStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), status: z.enum(["requested", "invoice_received", "paid", "rejected"]), note: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: payout } = await admin.from("payouts").select("*").eq("id", p.data.id).maybeSingle();
  if (!payout) return { error: "Cobro no encontrado" };
  const { error } = await admin.from("payouts").update({ status: p.data.status, admin_note: p.data.note || null, paid_at: p.data.status === "paid" ? new Date().toISOString() : null }).eq("id", payout.id);
  if (error) return { error: error.message };
  if (p.data.status === "paid") {
    await admin.from("earnings").update({ status: "paid" }).eq("payout_id", payout.id);
  } else if (p.data.status === "rejected") {
    // Libera los movimientos para que pueda volver a pedir el cobro.
    await admin.from("earnings").update({ payout_id: null }).eq("payout_id", payout.id);
  }
  await log(s.userId, `payout.${p.data.status}`, "payout", payout.id, { note: p.data.note });
  let info: string | undefined;
  if (p.data.status === "paid" || p.data.status === "rejected") {
    const { email, name } = await creatorEmail(payout.creator_id);
    if (email) {
      const amount = (payout.amount_cents / 100).toFixed(2).replace(".", ",") + " €";
      const mail = p.data.status === "paid"
        ? simpleMail(email, `Pago enviado: ${amount}`, `Hola ${name}, hemos hecho la transferencia de ${amount} a tu cuenta. Suele llegar en 1–2 días laborables.`)
        : simpleMail(email, `Tu cobro de ${amount} necesita cambios`, `Hola ${name}, no hemos podido procesar tu cobro de ${amount}.${p.data.note ? ` Motivo: ${p.data.note}` : ""} Revisa tus datos o tu factura en Mi dinero y vuelve a pedirlo.`);
      const r = await sendEmail(mail);
      info = r.ok ? `Correo enviado a ${email}.` : r.skipped ? "Correo no enviado: falta RESEND_API_KEY." : `Correo no enviado (${r.error}).`;
    }
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath(`/app/admin/creadores/${payout.creator_id}`);
  return { ok: true, info };
}

/** URL firmada (1 h) de un archivo del bucket privado: factura o grabación de estadísticas. */
export async function signedPrivateUrl(path: string): Promise<string | null> {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data } = await admin.storage.from("privado").createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/* ---------- Estadísticas ---------- */
const pctField = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).max(100).optional());
const statsSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "reviewed", "rejected"]),
  admin_note: z.string().trim().max(300).optional(),
  views_30d: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().int().min(0).optional()),
  female_pct: pctField,
  male_pct: pctField,
  age_13_17: pctField,
  age_18_24: pctField,
  age_25_34: pctField,
  age_35_44: pctField,
  age_45: pctField,
  countries: z.string().trim().max(300).optional(), // "ES 62, MX 12, AR 8"
  audience_country: z.string().trim().max(10).optional(),
});

export async function reviewStats(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = statsSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const d = p.data;
  const ages: Record<string, number> = {};
  if (d.age_13_17 != null) ages["13-17"] = d.age_13_17;
  if (d.age_18_24 != null) ages["18-24"] = d.age_18_24;
  if (d.age_25_34 != null) ages["25-34"] = d.age_25_34;
  if (d.age_35_44 != null) ages["35-44"] = d.age_35_44;
  if (d.age_45 != null) ages["45+"] = d.age_45;
  const countries: Record<string, number> = {};
  for (const part of (d.countries ?? "").split(",")) {
    const m = part.trim().match(/^([A-Za-z]{2,12})\s+(\d+(?:[.,]\d+)?)/);
    if (m) countries[m[1].toUpperCase()] = Number(m[2].replace(",", "."));
  }
  const audience = { views_30d: d.views_30d, female_pct: d.female_pct, male_pct: d.male_pct, ages: Object.keys(ages).length ? ages : undefined, countries: Object.keys(countries).length ? countries : undefined };
  const admin = createAdminClient();
  const { data: row } = await admin.from("stats_uploads").select("creator_id").eq("id", d.id).maybeSingle();
  if (!row) return { error: "No encontrado" };
  const { error } = await admin.from("stats_uploads").update({ status: d.status, admin_note: d.admin_note || null, audience: JSON.parse(JSON.stringify(audience)), reviewed_by: s.userId, reviewed_at: new Date().toISOString() }).eq("id", d.id);
  if (error) return { error: error.message };
  let info = "";
  if (d.audience_country) {
    await admin.from("creators").update({ audience_country: d.audience_country }).eq("user_id", row.creator_id);
    const { recomputeCreatorPrice } = await import("@/lib/metrics");
    await recomputeCreatorPrice(row.creator_id);
    info = "Audiencia principal actualizada y precio sugerido recalculado.";
  }
  await log(s.userId, `stats.${d.status}`, "stats_upload", d.id, { creator_id: row.creator_id });
  if (d.status !== "pending") {
    const { email, name } = await creatorEmail(row.creator_id);
    if (email) {
      await sendEmail(d.status === "reviewed" ? simpleMail(email, "Estadísticas revisadas", `Hola ${name}, hemos revisado tus estadísticas. Ya puedes ver tu audiencia en el panel, en Estadísticas.${d.admin_note ? ` Nota: ${d.admin_note}` : ""}`) : simpleMail(email, "Necesitamos otra grabación de tus estadísticas", `Hola ${name}, no hemos podido validar la grabación que subiste.${d.admin_note ? ` Motivo: ${d.admin_note}` : ""} Vuelve a grabarla desde Análisis de TikTok (últimos 30 días, Visión general y Espectadores) y súbela en Estadísticas.`));
    }
  }
  revalidatePath("/app/admin/estadisticas");
  revalidatePath(`/app/admin/creadores/${row.creator_id}`);
  return { ok: true, info };
}

/* ---------- Cuentas vinculadas ---------- */
export async function setLinkStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = z.object({ account_id: z.string().uuid(), creator_id: z.string().uuid(), status: z.enum(["pending", "linked", "rejected"]) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("creator_accounts").update({ link_status: p.data.status, linked_at: p.data.status === "linked" ? new Date().toISOString() : null }).eq("id", p.data.account_id);
  if (error) return { error: error.message };
  await log(s.userId, `account.${p.data.status}`, "creator_account", p.data.account_id);
  let info: string | undefined;
  if (p.data.status === "linked") {
    const { email, name } = await creatorEmail(p.data.creator_id);
    if (email) {
      const r = await sendEmail(simpleMail(email, "Cuenta vinculada", `Hola ${name}, hemos verificado tu cuenta. Ya puedes quitar el código de tu bio. ¡A por las campañas!`));
      info = r.ok ? `Correo enviado a ${email}.` : undefined;
    }
  }
  revalidatePath(`/app/admin/creadores/${p.data.creator_id}`);
  revalidatePath("/app/admin/creadores");
  return { ok: true, info };
}
