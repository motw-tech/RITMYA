"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgGuard } from "@/lib/orgs";
import { decideApplication } from "@/lib/campaign-flow";
import { adminRecipients, sendEmail, simpleMail } from "@/lib/email";
import { campaignFormats, FORMATS, parseCpmByFormat } from "@/lib/campaign-formats";
import { platformLabel, platformSchema } from "@/lib/platforms";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";

export interface MacroResult {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): MacroResult => ({ ok: false, error });

const schema = z.object({
  creator_id: z.string().uuid("Creador no válido."),
  campaign_id: z.string().uuid("Elige una campaña."),
  platform: platformSchema,
  format: z.enum(FORMATS).nullish(),
});

/**
 * Añade un macroinfluencer a una campaña de la organización (16/11/2026): su precio fijo (pactado por Ritmya, igual en
 * cualquier campaña) queda reservado en la bolsa como cualquier creador aceptado; él sube su vídeo como siempre.
 * En las campañas en las que decide Ritmya («Elegid vosotros»), queda como propuesta para que Ritmya la acepte.
 */
export async function addMacroToCampaign(input: z.input<typeof schema>): Promise<MacroResult> {
  const p = schema.safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Revisa los datos.");
  const d = p.data;
  const g = await orgGuard({ campaignId: d.campaign_id });
  if (!g.ok) return fail(g.error);
  const admin = createAdminClient();
  const [{ data: c }, { data: cr }, { data: acc }, { data: prev }] = await Promise.all([
    admin.from("campaigns").select("id, name, org_id, status, platforms, formats, content_type, cpm_by_format, selection_mode").eq("id", d.campaign_id).maybeSingle(),
    admin.from("creators").select("user_id, display_name, macro, macro_price_cents, review_status").eq("user_id", d.creator_id).maybeSingle(),
    admin.from("creator_accounts").select("platform").eq("creator_id", d.creator_id).eq("platform", d.platform).eq("link_status", "linked").limit(1),
    admin.from("campaign_applications").select("id, status").eq("campaign_id", d.campaign_id).eq("creator_id", d.creator_id).maybeSingle(),
  ]);
  if (!c || c.org_id !== g.orgId) return fail("Campaña no encontrada.");
  if (!["approved", "active"].includes(c.status)) return fail("Solo puedes añadir creadores a una campaña publicada y en marcha.");
  if (!cr?.macro || cr.macro_price_cents == null || cr.review_status !== "approved") return fail("Este creador ya no está disponible como macroinfluencer.");
  if (!c.platforms.includes(d.platform)) return fail(`Esta campaña no se publica en ${platformLabel(d.platform)}.`);
  if (!acc?.length) return fail(`Este creador no tiene vinculada su cuenta de ${platformLabel(d.platform)}.`);
  const byFormat = parseCpmByFormat(c.cpm_by_format);
  const format = byFormat ? (d.format ?? null) : null;
  if (byFormat && (!format || !campaignFormats(c).includes(format) || byFormat[format] == null)) return fail("Elige el formato que hará en esta campaña.");
  if (prev && ["accepted"].includes(prev.status)) return fail("Este creador ya está dentro de esta campaña.");

  const { error } = await admin.rpc("apply_to_campaign", { p_creator: d.creator_id, p_campaign: c.id, p_cents: cr.macro_price_cents, p_message: null, p_platform: d.platform, p_format: format ?? undefined });
  if (error) return fail(dbErrorMessage(error));
  const { data: app } = await admin.from("campaign_applications").select("id").eq("campaign_id", c.id).eq("creator_id", d.creator_id).maybeSingle();
  if (!app) return fail("No se ha podido añadir. Inténtalo de nuevo.");
  await logActivity(g.s.userId, "application.macro_added_by_org", "campaign", c.id, { application: app.id, creator: d.creator_id, cents: cr.macro_price_cents });

  const name = cr.display_name || "el creador";
  if (c.selection_mode === "ritmya") {
    // Decide Ritmya: queda pendiente y se avisa al equipo.
    const admins = await adminRecipients();
    const text = `La organización quiere a ${name} (macroinfluencer) en «${c.name}». Está como propuesta pendiente: acéptala desde la campaña.`;
    await Promise.all(admins.map((to) => sendEmail(simpleMail(to, `Macroinfluencer pedido en ${c.name}`, text, { label: "Ver la campaña", href: `${siteUrl()}/app/admin/campanas/${c.id}` }, "macro.requested")))).catch((e) => reportError("addMacroToCampaign: aviso a Ritmya", e));
    refresh(c.id);
    return { ok: true, info: `Pedido. En esta campaña decide Ritmya: te avisamos cuando ${name} esté dentro.` };
  }
  const r = await decideApplication(g.s.userId, "org", app.id, { action: "accept" }, null);
  refresh(c.id);
  if (!r.ok) return fail(r.error ?? "No se ha podido aceptar.");
  return { ok: true, info: `${name} ya está en «${c.name}». Le hemos avisado para que prepare su vídeo.` };
}

function refresh(campaignId: string) {
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
  revalidatePath("/app/admin");
  revalidatePath("/app/creador", "layout");
}
