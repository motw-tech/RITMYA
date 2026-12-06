import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { primaryAccount } from "@/lib/creators";
import { minimumStatusFor } from "@/lib/creator-minimum";
import { minimumCheckLabel } from "@/lib/creator/minimum";
import { ageCheck } from "@/lib/creator/demographics";

export interface ChecklistItem {
  label: string;
  ok: boolean;
  /**
   * «minimum»: el mínimo para entrar (TikTok); saltárselo exige una nota que queda registrada.
   * «age»: 18 años o más según su fecha de nacimiento (C3 de la auditoría de Joan): no se puede forzar.
   */
  key?: "minimum" | "age";
}

/** Lo que falta para poder aprobar a un creador (#170), con el mínimo para entrar (creator_minimum_status) y la edad. */
export async function approvalChecklist(creatorId: string): Promise<ChecklistItem[]> {
  const admin = createAdminClient();
  const [{ data: c, error: e1 }, { data: accounts, error: e2 }, minimum] = await Promise.all([
    admin.from("creators").select("onboarding_step, price_cents, display_name, birth_date").eq("user_id", creatorId).maybeSingle(),
    admin.from("creator_accounts").select("*").eq("creator_id", creatorId),
    minimumStatusFor(creatorId),
  ]);
  if (e1 || e2) throw new Error(`No se pudo comprobar el perfil: ${(e1 ?? e2)?.message}`);
  const main = primaryAccount(accounts ?? []);
  const age = ageCheck(c?.birth_date);
  return [
    { label: "Ha terminado el asistente de alta", ok: (c?.onboarding_step ?? 0) >= 5 },
    { label: "Tiene nombre visible", ok: !!c?.display_name?.trim() },
    { label: "Tiene precio por vídeo", ok: (c?.price_cents ?? 0) > 0 },
    { label: "Tiene una cuenta principal con cifras", ok: !!main },
    { label: "Su cuenta está vinculada (código en la bio) o verificada", ok: (accounts ?? []).some((a) => a.link_status === "linked" || (a.verified && a.link_status !== "unlinked")) },
    { label: minimumCheckLabel(minimum), ok: minimum.status === "ok", key: "minimum" },
    { label: age === "ok" ? "Tiene 18 años o más" : age === "missing" ? "Tiene 18 años o más: falta su fecha de nacimiento (añádela en «Perfil»)" : "Tiene 18 años o más: según su fecha de nacimiento es menor", ok: age === "ok", key: "age" },
  ];
}
