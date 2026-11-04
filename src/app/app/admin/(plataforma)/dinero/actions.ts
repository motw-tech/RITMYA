"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { formatMoney } from "@/lib/pricing";
import { payoutBreakdown } from "@/lib/money";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";

export interface AdminState {
  ok?: boolean;
  error?: string;
  info?: string;
  /** El servidor pide confirmar algo (importe alto, saldo negativo, pagar sin factura) antes de seguir. */
  confirm?: string;
}

const log = logActivity;

/** Por encima de este importe, un movimiento manual pide confirmación explícita (#161). */
const CONFIRM_ABOVE_CENTS = 100_000;

async function creatorEmail(id: string) {
  const admin = createAdminClient();
  const [{ data: u }, { data: p }] = await Promise.all([admin.auth.admin.getUserById(id), admin.from("profiles").select("full_name").eq("id", id).maybeSingle()]);
  return { email: u?.user?.email ?? null, name: p?.full_name ?? "creador" };
}

/* ---------- Movimientos (ganancias) ---------- */
const earningSchema = z.object({
  creator_id: z.string().uuid(),
  // Solo bonus y ajustes: un "vídeo aprobado" solo nace al aprobar un vídeo real de una campaña (#161).
  kind: z.enum(["bonus", "adjustment"]),
  amount_eur: z.coerce.number().min(-10000).max(10000),
  campaign_id: z.string().uuid().optional().or(z.literal("")),
  cost_bearer: z.enum(["org", "viralizamos"]).optional(),
  sound: z.string().trim().max(120).optional(),
  description: z.string().trim().max(300).optional(),
  status: z.enum(["pending", "available"]).default("available"),
  confirmed: z.string().optional(),
});

/**
 * Añade un bonus o un ajuste (función add_earning, en una transacción). Un bonus de campaña lo paga la organización
 * (se le carga y consume bolsa) o Viralizamos (coste interno). Genera la comisión de referido si procede (#159).
 */
export async function addEarning(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = earningSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const d = p.data;
  const cents = Math.round(d.amount_eur * 100);
  if (!cents) return { error: "El importe no puede ser 0." };
  if (d.kind === "bonus" && d.campaign_id && !d.cost_bearer) return { error: "Indica quién paga el bonus: la organización (se le carga) o Viralizamos." };
  const admin = createAdminClient();
  if (!d.confirmed) {
    // Confirmaciones: importe alto o un ajuste negativo que deja el disponible del creador por debajo de 0.
    const { data: summary } = await admin.rpc("creator_money_summary", { p_creator: d.creator_id });
    const available = (summary as { available_cents?: number } | null)?.available_cents ?? 0;
    if (Math.abs(cents) >= CONFIRM_ABOVE_CENTS) return { confirm: `Vas a ${cents > 0 ? "añadir" : "quitar"} ${formatMoney(Math.abs(cents))}. ¿Seguro?` };
    if (cents < 0 && available + cents < 0) return { confirm: `El disponible del creador quedará en ${formatMoney(available + cents)} (ahora ${formatMoney(available)}). ¿Seguro?` };
  }
  const { data, error } = await admin.rpc("add_earning", {
    p_creator: d.creator_id,
    p_kind: d.kind,
    p_cents: cents,
    p_status: d.status,
    p_campaign: d.campaign_id || null,
    p_sound: d.sound || null,
    p_description: d.description || null,
    p_cost_bearer: d.kind === "bonus" ? d.cost_bearer ?? "viralizamos" : null,
    p_actor: s.userId,
  });
  if (error) return { error: dbErrorMessage(error) };
  const r = data as { referral: { cents: number; pct: number } | null; charged_org: boolean };
  revalidatePath(`/app/admin/creadores/${d.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  if (r.charged_org) revalidatePath("/app/artista", "layout");
  return { ok: true, info: ["Movimiento guardado.", r.charged_org ? "Cargado a la organización." : "", r.referral ? `Comisión de referido generada: ${formatMoney(r.referral.cents)} (${r.referral.pct} %).` : ""].filter(Boolean).join(" ") };
}

/**
 * Cambia el estado de un movimiento (función set_earning_status): no si está en un cobro o pagado; cancelar un
 * vídeo aprobado devuelve el cargo a la organización; el referido sigue al origen. Avisa al creador (#160).
 */
export async function setEarningStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), status: z.enum(["pending", "available", "cancelled"]), reason: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_earning_status", { p_earning: p.data.id, p_status: p.data.status, p_actor: s.userId, p_reason: p.data.reason || null });
  if (error) return { error: dbErrorMessage(error) };
  // El dueño sale del propio movimiento, no del formulario.
  const r = data as { creator_id: string; amount_cents: number; charge_reversed_cents: number; video_cancelled: boolean; referral: string | null };
  const { email, name } = await creatorEmail(r.creator_id);
  if (email && p.data.status !== "available") {
    const what = `${formatMoney(Math.abs(r.amount_cents))}`;
    await sendEmail(
      p.data.status === "cancelled"
        ? simpleMail(email, "Movimiento cancelado en tu saldo", `Hola ${name}, hemos cancelado un movimiento de ${what} de tu saldo.${p.data.reason ? ` Motivo: ${p.data.reason}.` : ""} Si tienes dudas, escríbenos desde Ayuda.`)
        : simpleMail(email, "Movimiento retenido", `Hola ${name}, hemos dejado en pendiente un movimiento de ${what} de tu saldo.${p.data.reason ? ` Motivo: ${p.data.reason}.` : ""} Te avisaremos cuando esté disponible.`),
    );
  }
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/creador", "layout");
  if (r.charge_reversed_cents) revalidatePath("/app/artista", "layout");
  const notes = [
    r.charge_reversed_cents ? `Devueltos ${formatMoney(r.charge_reversed_cents)} a la organización.` : "",
    r.video_cancelled ? "El vídeo queda anulado." : "",
    r.referral === "updated" ? "Su comisión de referido sigue el mismo estado." : r.referral === "locked" ? "Ojo: la comisión de referido derivada ya está en un cobro o pagada; corrígela con un ajuste." : "",
  ].filter(Boolean);
  return { ok: true, info: notes.join(" ") || undefined };
}

/* ---------- Cobros ---------- */
/**
 * Cambia el estado de un cobro con la máquina de estados de la función set_payout_status (#11): pagado y rechazado
 * son finales; pagar sin factura exige confirmación explícita. El correo indica el NETO transferido (#53).
 */
export async function setPayoutStatus(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const s = await requireRole("admin");
  const p = z.object({ id: z.string().uuid(), status: z.enum(["requested", "invoice_received", "paid", "rejected"]), note: z.string().trim().max(300).optional(), without_invoice: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("set_payout_status", { p_payout: p.data.id, p_status: p.data.status, p_actor: s.userId, p_note: p.data.note || null, p_without_invoice: p.data.without_invoice === "1" });
  if (error) {
    if (error.hint === "no_invoice") return { error: error.message, confirm: "Este cobro no tiene factura. ¿Pagarlo igualmente? Quedará registrado." };
    return { error: dbErrorMessage(error) };
  }
  const r = data as { creator_id: string; amount_cents: number; fee_cents: number; net_cents: number };
  let info: string | undefined;
  if (p.data.status === "paid" || p.data.status === "rejected") {
    const { email, name } = await creatorEmail(r.creator_id);
    if (email) {
      const b = payoutBreakdown({ amount_cents: r.amount_cents, fee_cents: r.fee_cents, fee_pct: r.amount_cents ? Math.round((r.fee_cents / r.amount_cents) * 1000) / 10 : 0, net_cents: r.net_cents });
      const net = formatMoney(b.net_cents);
      const mail = p.data.status === "paid"
        ? simpleMail(email, `Pago enviado: ${net}`, `Hola ${name}, hemos hecho la transferencia de ${net} a tu cuenta (${b.text}). Suele llegar en 1–2 días laborables.`)
        : simpleMail(email, `Tu cobro de ${net} necesita cambios`, `Hola ${name}, no hemos podido procesar tu cobro de ${net}.${p.data.note ? ` Motivo: ${p.data.note}` : ""} Tu saldo vuelve a estar disponible: revisa tus datos o tu factura en Mi dinero y vuelve a pedirlo.`);
      const sent = await sendEmail(mail);
      info = sent.ok ? `Correo enviado a ${email}.` : sent.skipped ? "Correo no enviado: falta RESEND_API_KEY." : `Correo no enviado (${sent.error}).`;
      if (!sent.ok && !sent.skipped) reportError("setPayoutStatus: correo", sent.error, { payout: p.data.id });
    }
  }
  revalidatePath("/app/admin/dinero");
  revalidatePath(`/app/admin/creadores/${r.creator_id}`);
  revalidatePath("/app/creador", "layout");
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
