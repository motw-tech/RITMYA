"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";
import { getOutreach } from "@/lib/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import { discover, expandDueSeeds, expandSeed, markSignups, outreachSentKey, runSearch, send, sendStep, sentToday } from "@/lib/outreach";
import { normalizeTikTokHandle } from "@/lib/outreach-defaults";
import { runJob } from "@/lib/cron/run";
import { invalid, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const PATH = "/app/admin/captacion";

async function guard(perm: "config.edit" | "platform.manage" = "platform.manage") {
  const s = await requireRole("admin");
  return { s, denied: permissionError(s.profile, perm) };
}

const configSchema = z.object({
  enabled: z.boolean(),
  daily_limit: z.number("Escribe un número.").int().min(0).max(500, "Más de 500 al día quema el dominio."),
  follow_up_days: z.number("Escribe un número.").int().min(0).max(30),
  min_followers: z.number("Escribe un número.").int().min(0).max(100_000_000),
  expand_following: z.boolean(),
  following_per_seed: z.number("Escribe un número.").int().min(0).max(1000),
  expand_related: z.boolean(),
  expand_hashtags: z.boolean(),
  auto_seed_signups: z.boolean(),
  max_followers: z.number("Escribe un número.").int().min(0).max(100_000_000),
  regions: z.array(z.string().trim().toUpperCase().length(2, "Código de dos letras (ES, MX…).")).max(30),
  reply_to: z.union([z.literal(""), z.string().trim().email("Email no válido.").max(254)]),
  subject_1: z.string().trim().min(3, "Escribe el asunto.").max(200),
  body_1: z.string().trim().min(20, "Escribe el correo.").max(5000),
  subject_2: z.string().trim().max(200),
  body_2: z.string().trim().max(5000),
  cta_label: z.string().trim().min(2).max(60),
}).refine((v) => v.max_followers >= v.min_followers, { message: "El máximo de seguidores no puede ser menor que el mínimo.", path: ["max_followers"] });

export type OutreachInput = z.input<typeof configSchema>;
export interface SaveResult extends ActionState {
  version?: string | null;
}

export async function saveOutreachConfig(input: unknown, version: string | null): Promise<SaveResult> {
  const { s, denied } = await guard("config.edit");
  if (denied) return { error: denied };
  const p = configSchema.safeParse(input);
  if (!p.success) return invalid(p.error);
  const r = await saveConfig("outreach", p.data, s.userId, { expectedUpdatedAt: version, revalidate: [[PATH, "page"]] });
  return r.ok ? { ok: true, version: r.updatedAt } : { error: r.error };
}

const searchSchema = z.object({
  kind: z.enum(["hashtag", "keyword"]),
  query: z.string().trim().min(1, "Escribe el hashtag o la búsqueda.").max(120).transform((q) => q.replace(/^#/, "")),
  results_per_run: z.coerce.number().int().min(10).max(500).default(100),
});

export async function addSearch(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  const p = searchSchema.safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data, error } = await admin.from("outreach_searches").insert({ ...p.data, created_by: s.userId }).select("id").single();
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "outreach.search.add", "outreach_search", data.id, { query: p.data.query, kind: p.data.kind });
  revalidatePath(PATH);
  return { ok: true, id: data.id };
}

export async function toggleSearch(id: string, active: boolean): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { error } = await createAdminClient().from("outreach_searches").update({ active }).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, active ? "outreach.search.activate" : "outreach.search.pause", "outreach_search", id);
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteSearch(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { error } = await createAdminClient().from("outreach_searches").delete().eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "outreach.search.delete", "outreach_search", id);
  revalidatePath(PATH);
  return { ok: true };
}

/** Lanza una búsqueda ahora (Apify, hasta ~3 min). */
export async function runSearchNow(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { data: search } = await createAdminClient().from("outreach_searches").select("*").eq("id", id).maybeSingle();
  if (!search) return { error: "Esa búsqueda ya no existe." };
  try {
    const r = await runSearch(search);
    await audit(s.userId, "outreach.search.run", "outreach_search", id, r);
    revalidatePath(PATH);
    return { ok: true, info: `${r.found} creadores en los resultados · ${r.added} nuevos · ${r.withEmail} con email para escribirles.` };
  } catch (e) {
    revalidatePath(PATH);
    return { error: e instanceof Error ? e.message : "La búsqueda ha fallado." };
  }
}

/** Semillas: uno o varios usuarios de TikTok (uno por línea, con o sin @ o URL). */
export async function addSeeds(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  const raw = String(formData.get("handles") ?? "");
  const handles = [...new Set(raw.split(/[\s,;]+/).map((h) => normalizeTikTokHandle(h)).filter((h): h is string => !!h))];
  if (!handles.length) return { error: "Escribe al menos un usuario de TikTok (p. ej. @laura.canta)." };
  if (handles.length > 50) return { error: "Como mucho 50 de golpe." };
  const admin = createAdminClient();
  let n = 0;
  for (const handle of handles) {
    const { error } = await admin.from("outreach_seeds").insert({ handle, source: "manual", created_by: s.userId });
    if (!error) n += 1;
    else if (error.code !== "23505") return { error: dbErrorMessage(error) };
  }
  await audit(s.userId, "outreach.seed.add", "config", "outreach", { handles });
  revalidatePath(PATH);
  return { ok: true, info: n === handles.length ? `${n} semilla(s) añadidas: se exploran en la próxima pasada o ahora con «Explorar ya».` : `${n} añadidas; ${handles.length - n} ya estaban.` };
}

export async function toggleSeed(id: string, active: boolean): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { error } = await createAdminClient().from("outreach_seeds").update({ active }).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, active ? "outreach.seed.activate" : "outreach.seed.pause", "outreach_seed", id);
  revalidatePath(PATH);
  return { ok: true };
}

export async function deleteSeed(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { error } = await createAdminClient().from("outreach_seeds").delete().eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "outreach.seed.delete", "outreach_seed", id);
  revalidatePath(PATH);
  return { ok: true };
}

/** Explora una semilla ahora (Apify, hasta ~4 min). */
export async function expandSeedNow(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const { data: seed } = await createAdminClient().from("outreach_seeds").select("*").eq("id", id).maybeSingle();
  if (!seed) return { error: "Esa semilla ya no existe." };
  try {
    const r = await expandSeed(seed, undefined, { deadline: Date.now() + 270_000 });
    await audit(s.userId, "outreach.seed.run", "outreach_seed", id, r);
    revalidatePath(PATH);
    return { ok: true, info: `${r.candidates} perfiles relacionados · ${r.added} contactos nuevos (${r.withEmail} con email)${r.searches ? ` · ${r.searches} hashtag(s) añadidos como búsqueda` : ""}.` };
  } catch (e) {
    revalidatePath(PATH);
    return { error: e instanceof Error ? e.message : "La exploración ha fallado." };
  }
}

/** Ejecuta la tarea diaria a mano: búsquedas y envíos (respeta el interruptor y el límite). */
export async function runOutreachNow(what: "discover" | "send" | "signups" | "seeds"): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  try {
    if (what === "signups") {
      const n = await markSignups();
      revalidatePath(PATH);
      return { ok: true, info: `${n} contacto(s) nuevos con cuenta en Ritmya.` };
    }
    // Como la tarea programada «captacion» (runJob): si ya hay una pasada en marcha, esta no se lanza (auditoría 14/11/2026:
    // dos a la vez mandaban dos veces el mismo correo).
    const run = await runJob("captacion", () => (what === "discover" ? discover({ deadline: Date.now() + 270_000 }) : what === "seeds" ? expandDueSeeds({ deadline: Date.now() + 270_000, max: 1 }) : send({ deadline: Date.now() + 170_000 })));
    if (!run.ok || !run.summary) return { error: run.error ?? "No se ha podido lanzar." };
    const r = run.summary;
    await audit(s.userId, `outreach.run.${what}`, "config", "outreach", r);
    revalidatePath(PATH);
    if ("skipped" in r) return { info: String(r.skipped) };
    if ("stopped" in r) return { error: String(r.stopped) };
    return {
      ok: true,
      info:
        what === "discover"
          ? `${r.searches} búsqueda(s) lanzadas · ${r.added} creadores nuevos (${r.with_email} con email)${Number(r.errors) ? ` · ${r.errors} con error` : ""}.`
          : what === "seeds"
            ? r.seeds
              ? `${r.seeds} semilla explorada · ${r.added} contactos nuevos (${r.with_email} con email)${Number(r.errors) ? ` · con error` : ""}.`
              : "No hay semillas pendientes (se exploran cada 14 días)."
            : `${r.first} primeros correos y ${r.follow_ups} recordatorios enviados (hoy ya iban ${r.already_today})${Number(r.errors) ? ` · ${r.errors} con error` : ""}.`,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo ejecutar." };
  }
}

/** Escribe ahora a un contacto concreto (aunque el agente esté apagado; cuenta para el límite del día). */
export async function sendToLead(id: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const admin = createAdminClient();
  const { data: lead } = await admin.from("outreach_leads").select("*").eq("id", id).maybeSingle();
  if (!lead) return { error: "Ese contacto ya no existe." };
  if (!lead.email) return { error: "No tiene email." };
  if (!["new", "sent"].includes(lead.status)) return { error: "A este contacto ya no se le escribe (está en estado «" + lead.status + "»)." };
  const cfg = await getOutreach();
  // El límite diario también vale para los envíos a mano (auditoría 14/11/2026): protege la reputación del dominio.
  const today = await sentToday();
  if (today >= cfg.daily_limit) return { error: `Ya se han enviado ${today} correos hoy (límite ${cfg.daily_limit}). Sube el límite o espera a mañana.` };
  const r = await sendStep(lead, lead.status === "sent" ? 2 : 1, cfg);
  await audit(s.userId, "outreach.lead.send", "outreach_lead", id, { ok: r.ok, error: r.error ?? null });
  revalidatePath(PATH);
  return r.ok ? { ok: true, info: `Correo enviado a ${lead.email}.` } : { error: r.error ?? "No se pudo enviar." };
}

const leadStatusSchema = z.enum(["replied", "excluded", "new"]);

/** Marca un contacto: respondió, excluir (y a la lista) o volver a la cola. */
export async function setLeadStatus(id: string, status: string, note?: string): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Identificador no válido." };
  const st = leadStatusSchema.safeParse(status);
  if (!st.success) return { error: "Estado no válido." };
  const admin = createAdminClient();
  const { data: lead } = await admin.from("outreach_leads").select("id, email, status").eq("id", id).maybeSingle();
  if (!lead) return { error: "Ese contacto ya no existe." };
  if (st.data === "new" && !lead.email) return { error: "Sin email no se puede poner en la cola." };
  // Volver a la cola solo desde «excluido» o «rebotado» y nunca si esa persona se dio de baja ella misma (LSSI/RGPD).
  if (st.data === "new") {
    if (lead.status !== "excluded" && lead.status !== "bounced") return { error: "Solo se puede volver a la cola un contacto excluido o con rebote." };
    const { data: sup } = await admin.from("outreach_suppressions").select("reason").eq("email", lead.email!.toLowerCase()).maybeSingle();
    if (sup?.reason === "unsubscribed") return { error: "Esta persona se dio de baja: no se le puede volver a escribir." };
  }
  if (st.data === "excluded" && lead.email) await admin.from("outreach_suppressions").upsert({ email: lead.email.toLowerCase(), reason: "manual" }, { onConflict: "email", ignoreDuplicates: true });
  if (st.data === "new" && lead.email) await admin.from("outreach_suppressions").delete().eq("email", lead.email.toLowerCase()).neq("reason", "unsubscribed");
  const { error } = await admin.from("outreach_leads").update({ status: st.data, note: note?.trim().slice(0, 1000) || null, ...(st.data === "new" ? { attempts: 0, last_error: null, follow_up_at: null } : {}) }).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  // Vuelve a la cola a propósito: se liberan las reservas de sus correos para que se le pueda escribir otra vez.
  if (st.data === "new") await admin.from("scheduled_notices").delete().in("key", [outreachSentKey(id, 1), outreachSentKey(id, 2)]);
  await audit(s.userId, "outreach.lead.status", "outreach_lead", id, { from: lead.status, to: st.data });
  revalidatePath(PATH);
  return { ok: true };
}

/** Añade emails a la lista de exclusión a mano (uno por línea). */
export async function addSuppressions(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const { s, denied } = await guard();
  if (denied) return { error: denied };
  const raw = String(formData.get("emails") ?? "");
  const emails = [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 254))];
  if (!emails.length) return { error: "No hay ningún email válido." };
  const admin = createAdminClient();
  // Sin pisar el motivo de los que ya estaban: una baja («unsubscribed») que pasara a «manual» se podría volver a la cola.
  const { error } = await admin.from("outreach_suppressions").upsert(emails.map((email) => ({ email, reason: "manual" as const })), { onConflict: "email", ignoreDuplicates: true });
  if (error) return { error: dbErrorMessage(error) };
  await admin.from("outreach_leads").update({ status: "excluded", note: "Excluido a mano" }).in("email", emails).in("status", ["new", "sent", "followed_up"]);
  await audit(s.userId, "outreach.suppress", "config", "outreach", { count: emails.length });
  revalidatePath(PATH);
  return { ok: true, info: `${emails.length} email(s) en la lista de exclusión.` };
}
