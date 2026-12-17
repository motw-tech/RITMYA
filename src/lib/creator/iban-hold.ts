import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { dbErrorMessage } from "@/lib/db";
import { adminIbanHoldText, adminIbanHoldUntil } from "@/lib/creator/fiscal";

/** Mensaje si el IBAN del creador está en la espera de 72 h tras cambiarlo el admin (SEC-2); null si se puede pagar. */
export async function ibanHold(creatorId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().from("creators").select("fiscal").eq("user_id", creatorId).maybeSingle();
  if (error) return dbErrorMessage(error);
  const until = adminIbanHoldUntil(data?.fiscal ?? null);
  return until ? adminIbanHoldText(until) : null;
}
