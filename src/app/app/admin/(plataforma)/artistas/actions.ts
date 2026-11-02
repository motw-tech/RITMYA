"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessLinkFor, createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { sendEmail, simpleMail } from "@/lib/email";
import type { Json } from "@/lib/database.types";

export interface OrgState {
  ok?: boolean;
  error?: string;
  info?: string;
  link?: string;
  name?: string;
  email?: string;
}

async function log(actorId: string, action: string, objectType: string, objectId: string, details?: Record<string, unknown>) {
  const admin = createAdminClient();
  await admin.from("activity_log").insert({ actor_id: actorId, action, object_type: objectType, object_id: objectId, details: (details ?? null) as Json });
}

const url = z.string().trim().url().max(300).or(z.literal("")).optional();
const orgSchema = z.object({
  name: z.string().trim().min(2, "El nombre es obligatorio").max(120),
  type: z.enum(["artist", "label", "distributor", "manager", "brand"]).default("artist"),
  spotify_url: url,
  instagram_url: url,
  tiktok_url: url,
  website: url,
  contact_email: z.string().trim().email().or(z.literal("")).optional(),
  contact_phone: z.string().trim().max(40).optional(),
  fiscal_name: z.string().trim().max(200).optional(),
  fiscal_id: z.string().trim().max(40).optional(),
  fiscal_address: z.string().trim().max(300).optional(),
  internal_note: z.string().trim().max(2000).optional(),
});

const clean = (d: z.infer<typeof orgSchema>) => ({
  name: d.name,
  type: d.type,
  spotify_url: d.spotify_url || null,
  instagram_url: d.instagram_url || null,
  tiktok_url: d.tiktok_url || null,
  website: d.website || null,
  contact_email: d.contact_email || null,
  contact_phone: d.contact_phone || null,
  fiscal_name: d.fiscal_name || null,
  fiscal_id: d.fiscal_id || null,
  fiscal_address: d.fiscal_address || null,
  internal_note: d.internal_note || null,
});

/** Alta de organización; opcionalmente invita a la primera persona del equipo y devuelve su enlace. */
export async function createOrganization(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const raw = Object.fromEntries(formData);
  const p = orgSchema.safeParse(raw);
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos (los enlaces con https://)." };
  const first = z.object({ member_name: z.string().trim().max(120).optional(), member_email: z.string().trim().email().or(z.literal("")).optional() }).safeParse(raw);
  const admin = createAdminClient();
  const { data: org, error } = await admin.from("organizations").insert({ ...clean(p.data), created_by: s.userId }).select("id").single();
  if (error || !org) return { error: error?.message ?? "No se pudo crear" };
  await log(s.userId, "org.create", "organization", org.id, { type: p.data.type });

  if (first.success && first.data.member_email) {
    const r = await inviteMemberInternal(s.userId, org.id, first.data.member_email, first.data.member_name || p.data.name, "owner", false);
    if (r.error) return { error: `Organización creada, pero la invitación falló: ${r.error}` };
    return { ok: true, link: r.link, name: first.data.member_name || p.data.name, email: first.data.member_email, info: org.id };
  }
  redirect(`/app/admin/artistas/${org.id}`);
}

export async function updateOrganization(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const raw = Object.fromEntries(formData);
  const id = z.string().uuid().safeParse(raw.id);
  const p = orgSchema.safeParse(raw);
  if (!id.success || !p.success) return { error: p.success ? "Id no válido" : p.error.issues[0]?.message ?? "Revisa los campos" };
  const admin = createAdminClient();
  const { error } = await admin.from("organizations").update({ ...clean(p.data), updated_at: new Date().toISOString() }).eq("id", id.data);
  if (error) return { error: error.message };
  await log(s.userId, "org.update", "organization", id.data);
  revalidatePath(`/app/admin/artistas/${id.data}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

export async function deleteOrganization(id: string): Promise<OrgState> {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const { error } = await admin.from("organizations").delete().eq("id", id);
  if (error) return { error: error.message };
  await log(s.userId, "org.delete", "organization", id);
  redirect("/app/admin/artistas");
}

/* ---------- Equipo ---------- */
async function inviteMemberInternal(actorId: string, orgId: string, emailRaw: string, fullName: string, role: "owner" | "member", sendMail: boolean): Promise<{ link?: string; error?: string; mailed?: boolean }> {
  const admin = createAdminClient();
  const email = emailRaw.trim().toLowerCase();
  let userId: string;
  try {
    const r = await createUserAsAdmin({ email, fullName, role: "artist", invite: false });
    userId = r.userId;
    await ensureProfile(userId, "artist", fullName);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }
  // Si ya era creador, no lo convertimos: avisamos.
  const { data: prof } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (prof && prof.role !== "artist" && prof.role !== "admin") return { error: "Ese email ya tiene una cuenta de creador. Usa otro email para el equipo." };

  const { error } = await admin.from("organization_members").upsert({ org_id: orgId, user_id: userId, email, full_name: fullName, role, status: "active", invited_by: actorId, joined_at: new Date().toISOString() }, { onConflict: "org_id,email" });
  if (error) return { error: error.message };
  await log(actorId, "org.invite", "organization", orgId, { email, role });

  let link: string;
  try {
    link = await accessLinkFor(email, "/app/artista");
  } catch (e) {
    return { error: `Miembro añadido, pero no se pudo generar el enlace: ${e instanceof Error ? e.message : "error"}` };
  }
  let mailed = false;
  if (sendMail) {
    const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
    const r = await sendEmail(simpleMail(email, `Tu acceso a Viralizamos (${org?.name ?? "tu organización"})`, `Hola ${fullName}, te hemos dado acceso al panel de ${org?.name ?? "tu organización"} en Viralizamos. Desde ahí verás las campañas, podrás aprobarlas y seguir los vídeos de los creadores. Entra con el botón de abajo (enlace de un solo uso).`, { label: "Entrar en mi panel", href: link }));
    mailed = r.ok;
  }
  return { link, mailed };
}

export async function inviteMember(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ org_id: z.string().uuid(), full_name: z.string().trim().min(2, "Nombre de la persona").max(120), email: z.string().trim().email("Email no válido"), role: z.enum(["owner", "member"]).default("member"), send_mail: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const r = await inviteMemberInternal(s.userId, p.data.org_id, p.data.email, p.data.full_name, p.data.role, !!p.data.send_mail);
  if (r.error) return { error: r.error };
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true, link: r.link, name: p.data.full_name, email: p.data.email, info: r.mailed ? "Correo enviado." : undefined };
}

export async function memberAccessLink(memberId: string): Promise<{ ok: boolean; link?: string; error?: string }> {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: m } = await admin.from("organization_members").select("email").eq("id", memberId).maybeSingle();
  if (!m) return { ok: false, error: "No encontrado" };
  try {
    return { ok: true, link: await accessLinkFor(m.email, "/app/artista") };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}

export async function removeMember(_prev: OrgState, formData: FormData): Promise<OrgState> {
  const s = await requireRole("admin");
  const p = z.object({ member_id: z.string().uuid(), org_id: z.string().uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return { error: "Datos no válidos" };
  const admin = createAdminClient();
  const { error } = await admin.from("organization_members").update({ status: "removed" }).eq("id", p.data.member_id);
  if (error) return { error: error.message };
  await log(s.userId, "org.member_removed", "organization", p.data.org_id, { member_id: p.data.member_id });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true };
}
