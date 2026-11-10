"use server";
import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, proposalAcceptedMail, sendEmail } from "@/lib/email";
import { audit } from "@/lib/audit";
import { dbErrorMessage } from "@/lib/db";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { PROPOSAL_TOKEN_RE, todayMadrid } from "@/lib/proposals";
import type { ActionState } from "@/lib/action-state";

/** El cliente acepta la propuesta desde el enlace: solo si sigue siendo válida y no estaba aceptada. Avisa a los admins. */
export async function acceptProposal(token: string): Promise<ActionState> {
  if (typeof token !== "string" || !(token.length <= 120 && PROPOSAL_TOKEN_RE.test(token))) return { error: "Enlace no válido." };
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("proposals")
    .update({ status: "accepted", accepted_at: new Date().toISOString() })
    .eq("token", token)
    .neq("status", "accepted")
    .gte("valid_until", todayMadrid())
    .select("id, recipient_name, recipient_company, total_cents")
    .maybeSingle();
  if (error) return { error: dbErrorMessage(error, "No se ha podido aceptar. Inténtalo de nuevo.") };
  if (!data) return { error: "Esta propuesta ya está aceptada o ha caducado. Escríbenos y lo vemos." };
  await audit(null, "proposal.accepted", "proposal", data.id, { recipient: data.recipient_company || data.recipient_name });
  after(async () => {
    const to = await adminRecipients();
    if (to.length) await sendEmail(proposalAcceptedMail(to, { name: data.recipient_name, company: data.recipient_company, total: formatMoney(Number(data.total_cents)), href: `${siteUrl()}/app/admin/propuestas/${data.id}` }), { proposal_id: data.id });
  });
  revalidatePath(`/propuesta/${token}`);
  revalidatePath("/app/admin/propuestas", "layout");
  return { ok: true };
}
