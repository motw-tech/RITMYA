import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { primaryAccount } from "@/lib/creators";

/** Lo que falta para poder aprobar a un creador (#170). */
export async function approvalChecklist(creatorId: string): Promise<{ label: string; ok: boolean }[]> {
  const admin = createAdminClient();
  const [{ data: c, error: e1 }, { data: accounts, error: e2 }] = await Promise.all([
    admin.from("creators").select("onboarding_step, price_cents, display_name").eq("user_id", creatorId).maybeSingle(),
    admin.from("creator_accounts").select("*").eq("creator_id", creatorId),
  ]);
  if (e1 || e2) throw new Error(`No se pudo comprobar el perfil: ${(e1 ?? e2)?.message}`);
  const main = primaryAccount(accounts ?? []);
  return [
    { label: "Ha terminado el asistente de alta", ok: (c?.onboarding_step ?? 0) >= 5 },
    { label: "Tiene nombre visible", ok: !!c?.display_name?.trim() },
    { label: "Tiene precio por vídeo", ok: (c?.price_cents ?? 0) > 0 },
    { label: "Tiene una cuenta principal con cifras", ok: !!main },
    { label: "Su cuenta está vinculada (código en la bio) o verificada", ok: (accounts ?? []).some((a) => a.link_status === "linked" || (a.verified && a.link_status !== "unlinked")) },
  ];
}

