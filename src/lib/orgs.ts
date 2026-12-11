import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireRole, type SessionInfo } from "@/lib/auth";
import { memberCan, PERMISSION_DENIED, type OrgPermission } from "@/lib/campaign-rules";
import { reportError } from "@/lib/db";
import { fetchAll } from "@/lib/paginate";
import type { Campaign, MemberRole, Organization, OrganizationMember, OrgType } from "@/lib/database.types";

export { ORG_TYPES, orgTypeLabel, CAMPAIGN_STATUS } from "@/lib/org-types";

/** Cookie con la organización activa de quien pertenece a varias (#147). Se valida siempre contra sus membresías. */
export const ACTIVE_ORG_COOKIE = "vz_org";

export interface OrgSummary {
  id: string;
  name: string;
  type: OrgType;
  role: MemberRole;
}
export interface OrgBundle {
  org: Organization;
  membership: OrganizationMember;
  members: OrganizationMember[];
  /** Todas las organizaciones del usuario (para el selector). */
  orgs: OrgSummary[];
}

/**
 * Membresías activas del usuario. Una invitación pendiente (`invited`, hecha por el responsable desde el panel) ya
 * no se activa sola al entrar: la persona la acepta con «Aceptar invitación» (pendingInvitations + answerInvitation,
 * S3-3).
 */
const myMemberships = cache(async (userId: string): Promise<OrganizationMember[]> => {
  const admin = createAdminClient();
  const { data, error } = await admin.from("organization_members").select("*").eq("user_id", userId).eq("status", "active").order("joined_at");
  if (error) reportError("orgs: membresías", error, { userId });
  return data ?? [];
});

/** Invitaciones pendientes de aceptar de la persona (con el nombre de la organización y quién invitó). */
export async function pendingInvitations(userId: string): Promise<{ id: string; orgName: string; role: MemberRole }[]> {
  const admin = createAdminClient();
  const { data, error } = await admin.from("organization_members").select("id, role, organizations(name)").eq("user_id", userId).eq("status", "invited").order("invited_at");
  if (error) reportError("orgs: invitaciones", error, { userId });
  return (data ?? []).map((m) => ({ id: m.id, role: m.role, orgName: (m.organizations as { name: string } | null)?.name ?? "una organización" }));
}

async function bundleFor(memberships: OrganizationMember[], membership: OrganizationMember): Promise<OrgBundle | null> {
  const admin = createAdminClient();
  const [{ data: orgs }, { data: members }] = await Promise.all([
    admin.from("organizations").select("*").in("id", memberships.map((m) => m.org_id)),
    admin.from("organization_members").select("*").eq("org_id", membership.org_id).neq("status", "removed").order("invited_at"),
  ]);
  const org = orgs?.find((o) => o.id === membership.org_id);
  if (!org) return null;
  return {
    org,
    membership,
    members: members ?? [],
    orgs: memberships.flatMap((m) => {
      const o = orgs?.find((x) => x.id === m.org_id);
      return o ? [{ id: o.id, name: o.name, type: o.type, role: m.role }] : [];
    }),
  };
}

/**
 * Organización con la que trabaja el usuario: la indicada (si es miembro), la de la cookie o la primera.
 * Null si no pertenece a ninguna. Acepta la sesión o el id.
 */
export async function getMyOrg(who: SessionInfo | string, opts: { orgId?: string } = {}): Promise<OrgBundle | null> {
  return myOrg(typeof who === "string" ? who : who.userId, opts.orgId);
}

/** Membresía con la que se trabaja: la de la organización indicada (si es miembro), la de la cookie o la primera. */
const pickMembership = cache(async (userId: string, orgId: string | undefined): Promise<{ memberships: OrganizationMember[]; membership: OrganizationMember } | null> => {
  const memberships = await myMemberships(userId);
  if (!memberships.length) return null;
  const store = await cookies();
  const wanted = orgId ?? store.get(ACTIVE_ORG_COOKIE)?.value;
  return { memberships, membership: memberships.find((m) => m.org_id === wanted) ?? memberships[0] };
});

/**
 * Id de la organización activa (la misma que elige getMyOrg sin `orgId`), sin esperar a leer la organización y el
 * equipo: el layout lanza con él los contadores del menú a la vez que getMyOrg. Solo vale si getMyOrg no da null.
 */
export async function activeOrgId(userId: string): Promise<string | null> {
  return (await pickMembership(userId, undefined))?.membership.org_id ?? null;
}

/** Membresía activa (la de la cookie o la primera), ya leída con las demás: sin otra consulta. */
export async function activeMembership(userId: string): Promise<OrganizationMember | null> {
  return (await pickMembership(userId, undefined))?.membership ?? null;
}

/** Memorizada por petición con argumentos primitivos (layout y página la piden a la vez). */
const myOrg = cache(async (userId: string, orgId: string | undefined): Promise<OrgBundle | null> => {
  const picked = await pickMembership(userId, orgId);
  return picked ? bundleFor(picked.memberships, picked.membership) : null;
});

/** Organización de una campaña si el usuario es miembro (los enlaces de los emails abren aunque no sea la activa). */
export async function getOrgForCampaign(who: SessionInfo, campaignId: string): Promise<OrgBundle | null> {
  const { data: c } = await createAdminClient().from("campaigns").select("org_id").eq("id", campaignId).maybeSingle();
  if (!c) return null;
  const bundle = await getMyOrg(who, { orgId: c.org_id });
  return bundle && bundle.org.id === c.org_id ? bundle : null;
}

/** Campañas visibles para la organización: nunca los borradores que prepara Ritmya (#139). */
export async function getOrgCampaigns(orgId: string): Promise<Campaign[]> {
  // Desde el servidor (auditoría 14/11/2026): el artista no lee campaigns con su sesión. orgId sale siempre de su bundle.
  const supabase = createAdminClient();
  // Lanza si la lectura falla: no puede pasar por «todavía no hay campañas». Todas, en páginas de 1.000 (auditoría
  // 25/11/2026: con más, PostgREST cortaba sin avisar y las antiguas desaparecían).
  return fetchAll((from, to) => supabase.from("campaigns").select("*").eq("org_id", orgId).neq("status", "draft").order("created_at", { ascending: false }).order("id").range(from, to));
}

/** Listado de campañas de la organización: solo las columnas que enseña la lista (sin brief, reglas ni notas). Lanza si falla. */
export async function getOrgCampaignList(orgId: string) {
  const supabase = createAdminClient();
  // Todas, en páginas de 1.000 (auditoría 25/11/2026): ver getOrgCampaigns.
  return fetchAll((from, to) =>
    supabase
      .from("campaigns")
      .select("id, name, status, artist_name, song_title, start_date, end_date, finished_at, budget_cents, cover_url, cover_video_url, content_type, formats, selection_mode, review_mode, trend_by_ritmya")
      .eq("org_id", orgId)
      .neq("status", "draft")
      // Las propuestas a macroinfluencers (16/11/2026) van aparte, en su apartado.
      .neq("kind", "macro")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
}

/**
 * Comprueba pertenencia activa y que la organización no esté pausada (con la clave de servicio, para acciones).
 * `allowPaused`: solo para recargar saldo, que no mueve dinero ni campañas y es lo que necesita una organización
 * pausada por falta de saldo.
 */
export async function assertMember(userId: string, orgId: string, opts: { allowPaused?: boolean } = {}): Promise<OrganizationMember> {
  const admin = createAdminClient();
  const [{ data }, { data: org }] = await Promise.all([
    admin.from("organization_members").select("*").eq("user_id", userId).eq("org_id", orgId).eq("status", "active").maybeSingle(),
    admin.from("organizations").select("status, review_status").eq("id", orgId).maybeSingle(),
  ]);
  if (!data || !org) throw new Error("No perteneces a esta organización.");
  // Cuenta rechazada por Ritmya (auditoría 15/11/2026): puede entrar y verlo todo, pero no actuar.
  if (org.review_status === "rejected") throw new Error("No hemos podido aceptar tu cuenta: escríbenos desde Ayuda si crees que es un error.");
  if (org.status !== "active" && !opts.allowPaused) throw new Error("Tu organización está pausada: habla con Ritmya.");
  return data;
}

/* ---------- Autorización de las acciones del panel (#259) ---------- */

export type OrgTarget = { orgId: string } | { campaignId: string } | { applicationId: string } | { videoId: string };

/** Organización (y campaña) a la que pertenece un recurso. */
export async function resolveOrgFor(t: OrgTarget): Promise<{ orgId: string; campaignId: string | null } | null> {
  const admin = createAdminClient();
  if ("orgId" in t) return { orgId: t.orgId, campaignId: null };
  let campaignId: string | null = null;
  if ("campaignId" in t) campaignId = t.campaignId;
  else if ("applicationId" in t) campaignId = (await admin.from("campaign_applications").select("campaign_id").eq("id", t.applicationId).maybeSingle()).data?.campaign_id ?? null;
  else campaignId = (await admin.from("campaign_videos").select("campaign_id").eq("id", t.videoId).maybeSingle()).data?.campaign_id ?? null;
  if (!campaignId) return null;
  const { data: c } = await admin.from("campaigns").select("org_id, status").eq("id", campaignId).maybeSingle();
  // Los borradores de Ritmya no existen para la organización (#139).
  if (!c || c.status === "draft") return null;
  return { orgId: c.org_id, campaignId };
}

export type OrgGuard = { ok: true; s: SessionInfo; member: OrganizationMember; orgId: string; campaignId: string | null } | { ok: false; error: string };

/**
 * Regla de acceso de todas las acciones del panel de la organización, en un solo sitio: rol «artist»
 * (en modo vista, requireRole corta la acción), recurso existente, miembro activo de una organización activa
 * y permiso de su rol en el equipo. `allowPaused` (solo recargas) deja pasar a una organización pausada.
 */
export async function orgGuard(t: OrgTarget, perm: OrgPermission = "campaigns", opts: { allowPaused?: boolean } = {}): Promise<OrgGuard> {
  const s = await requireRole("artist");
  const r = await resolveOrgFor(t);
  if (!r) return { ok: false, error: "No encontrado." };
  let member: OrganizationMember;
  try {
    member = await assertMember(s.userId, r.orgId, opts);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Sin permiso." };
  }
  if (!memberCan(member, perm)) return { ok: false, error: PERMISSION_DENIED[perm] };
  return { ok: true, s, member, orgId: r.orgId, campaignId: r.campaignId };
}

/** Avisos del panel que se ven y se cuentan como «sin leer»: los últimos N, sin fecha (página Avisos y contador). */
export const ORG_NOTICES_LIMIT = 100;

/**
 * Pendientes de la organización sin descargar filas (#152, #257): campañas por aprobar, propuestas de precio,
 * vídeos por revisar y publicaciones que la verificación automática dejó para revisión manual (#326, mismo
 * criterio que «Te toca» y el filtro «Publicación por revisar»), y avisos sin leer de la persona.
 */
export async function orgPendingCounts(orgId: string, userId: string, member?: Pick<OrganizationMember, "role" | "can_review_videos">): Promise<{ todo: number; unread: number }> {
  const admin = createAdminClient();
  // Solo lo que esta persona puede decidir (auditoría 15/11/2026): sin las campañas en las que decide Ritmya y, sin el
  // permiso de vídeos, sin vídeos ni publicaciones. Con la membresía ya leída (el layout), sin volver a pedirla.
  const me = member ?? (await admin.from("organization_members").select("role, can_review_videos").eq("org_id", orgId).eq("user_id", userId).eq("status", "active").maybeSingle()).data;
  const canVideos = !!me && memberCan(me, "videos");
  const [{ count: approvals }, { count: proposals }, { count: videos }, { count: publications }, { data: recent }] = await Promise.all([
    admin.from("campaigns").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "pending_approval"),
    admin.from("campaign_applications").select("id, campaigns!inner(org_id)", { count: "exact", head: true }).eq("campaigns.org_id", orgId).eq("status", "requested").neq("campaigns.selection_mode", "ritmya"),
    admin.from("campaign_videos").select("id, campaigns!inner(org_id)", { count: "exact", head: true }).eq("campaigns.org_id", orgId).eq("status", "submitted").neq("campaigns.review_mode", "ritmya"),
    admin.from("campaign_videos").select("id, campaigns!inner(org_id)", { count: "exact", head: true }).eq("campaigns.org_id", orgId).eq("status", "approved").neq("campaigns.review_mode", "ritmya").eq("publication_status", "submitted").not("verification", "is", null),
    // Los últimos avisos con su lectura por esta persona en la misma consulta (sin leer = sin fila de lectura).
    admin
      .from("org_notifications")
      .select("id, org_notification_reads(notification_id)")
      .eq("org_id", orgId)
      .or(`user_id.is.null,user_id.eq.${userId}`)
      .eq("org_notification_reads.user_id", userId)
      .order("created_at", { ascending: false })
      .limit(ORG_NOTICES_LIMIT),
  ]);
  const unread = (recent ?? []).filter((n) => !n.org_notification_reads?.length).length;
  return { todo: (approvals ?? 0) + (proposals ?? 0) + (canVideos ? (videos ?? 0) + (publications ?? 0) : 0), unread };
}

/** Responsables activos de una organización (para avisos de equipo). */
export async function orgOwners(orgId: string): Promise<{ email: string; full_name: string | null; user_id: string | null }[]> {
  const { data } = await createAdminClient().from("organization_members").select("email, full_name, user_id").eq("org_id", orgId).eq("status", "active").eq("role", "owner");
  return data ?? [];
}
