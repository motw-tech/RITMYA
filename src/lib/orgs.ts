import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Campaign, Organization, OrganizationMember } from "@/lib/database.types";

export { ORG_TYPES, orgTypeLabel, CAMPAIGN_STATUS } from "@/lib/org-types";

export interface OrgBundle {
  org: Organization;
  membership: OrganizationMember;
  members: OrganizationMember[];
}

/** Organización del usuario con sesión (la primera activa). Null si no pertenece a ninguna. */
export async function getMyOrg(userId: string): Promise<OrgBundle | null> {
  const supabase = await createClient();
  const { data: membership } = await supabase.from("organization_members").select("*").eq("user_id", userId).eq("status", "active").order("joined_at").limit(1).maybeSingle();
  if (!membership) return null;
  const [{ data: org }, { data: members }] = await Promise.all([
    supabase.from("organizations").select("*").eq("id", membership.org_id).maybeSingle(),
    supabase.from("organization_members").select("*").eq("org_id", membership.org_id).neq("status", "removed").order("invited_at"),
  ]);
  if (!org) return null;
  return { org, membership, members: members ?? [] };
}

export async function getOrgCampaigns(orgId: string): Promise<Campaign[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("campaigns").select("*").eq("org_id", orgId).order("created_at", { ascending: false });
  return data ?? [];
}

/** Comprueba pertenencia con la clave de servicio (para acciones de servidor). */
export async function assertMember(userId: string, orgId: string): Promise<OrganizationMember> {
  const admin = createAdminClient();
  const { data } = await admin.from("organization_members").select("*").eq("user_id", userId).eq("org_id", orgId).eq("status", "active").maybeSingle();
  if (!data) throw new Error("No perteneces a esta organización.");
  return data;
}
