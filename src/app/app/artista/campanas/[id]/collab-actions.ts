"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { orgGuard } from "@/lib/orgs";
import { closeCampaign } from "@/lib/campaign-flow";
import { dbErrorMessage } from "@/lib/db";
import { formatDateTimeEs } from "@/lib/dates";
import { STAGE_NOUN, isCollabStage } from "@/lib/collab";
import { tellCollabCreator } from "@/lib/collab-server";

export interface CollabResult {
  ok: boolean;
  error?: string;
  info?: string;
}
const fail = (error: string): CollabResult => ({ ok: false, error });
const uuid = z.string().uuid("Id no válido");

function refresh(campaignId: string) {
  revalidatePath(`/app/artista/campanas/${campaignId}`);
  revalidatePath("/app/creador", "layout");
  revalidatePath(`/app/admin/campanas/${campaignId}`);
}

/** Bloque 6b: el artista aprueba el guion o el borrador (pasa al paso siguiente, 24 h) o pide cambios (otras 24 h). */
export async function decideCollabStepOrg(input: { step_id: string; approve: boolean; comment?: string }): Promise<CollabResult> {
  const p = z.object({ step_id: uuid, approve: z.boolean(), comment: z.string().trim().max(2000, "Comentario: máximo 2.000 caracteres").optional() }).safeParse(input);
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Datos no válidos.");
  const admin = createAdminClient();
  const { data: step } = await admin.from("collab_steps").select("campaign_id").eq("id", p.data.step_id).maybeSingle();
  if (!step) return fail("No encontrado.");
  const g = await orgGuard({ campaignId: step.campaign_id }, "videos");
  if (!g.ok) return fail(g.error);
  if (!p.data.approve && (p.data.comment ?? "").length < 3) return fail("Explica qué cambiar: se lo enviamos al creador.");
  const { data, error } = await admin.rpc("decide_collab_step", { p_step: p.data.step_id, p_actor: g.s.userId, p_approve: p.data.approve, p_comment: p.data.comment ?? "" });
  if (error) return fail(dbErrorMessage(error));
  const r = data as { creator_id: string; campaign_id: string; kind: "script" | "draft"; stage: string };
  const { data: c } = await admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle();
  const name = c?.name ?? "la colaboración";
  if (p.data.approve) {
    const next = isCollabStage(r.stage) ? r.stage : "publish";
    const text = next === "publish"
      ? `El artista ha aprobado tu borrador de «${name}». Ya puedes publicarlo: tienes 24 h para hacerlo y pegar el enlace en la plataforma.`
      : `El artista ha aprobado tu guion de «${name}». Ahora graba el borrador y súbelo: tienes 24 h.`;
    await tellCollabCreator(r.creator_id, `${r.kind === "script" ? "Guion" : "Borrador"} aprobado · ${name}`, text, r.campaign_id);
  } else {
    await tellCollabCreator(r.creator_id, `Cambios en ${STAGE_NOUN[r.kind]} · ${name}`, `El artista pide cambios en ${STAGE_NOUN[r.kind]} de «${name}»: ${p.data.comment}. Tienes 24 h para enviarlo de nuevo.`, r.campaign_id);
  }
  refresh(r.campaign_id);
  return { ok: true, info: p.data.approve ? "Aprobado. Se lo hemos dicho al creador." : "Cambios pedidos. Se lo hemos dicho al creador." };
}

/** Plazo vencido: 24 h más, una sola vez por paso. */
export async function extendCollabOrg(input: { application_id: string }): Promise<CollabResult> {
  const p = z.object({ application_id: uuid }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ applicationId: p.data.application_id }, "videos");
  if (!g.ok) return fail(g.error);
  const admin = createAdminClient();
  const { data: due, error } = await admin.rpc("extend_collab_stage", { p_application: p.data.application_id, p_actor: g.s.userId });
  if (error) return fail(dbErrorMessage(error));
  const { data: a } = await admin.from("campaign_applications").select("creator_id, campaign_id, collab_stage, campaigns(name)").eq("id", p.data.application_id).maybeSingle();
  if (a) {
    const stage = isCollabStage(a.collab_stage) ? a.collab_stage : "draft";
    const name = (a.campaigns as { name: string } | null)?.name ?? "la colaboración";
    await tellCollabCreator(a.creator_id, `Tienes 24 h más · ${name}`, `El artista te da 24 h más para enviar ${STAGE_NOUN[stage]} de «${name}»: hasta el ${formatDateTimeEs(due as string)}. Es la última ampliación de este paso.`, a.campaign_id);
    refresh(a.campaign_id);
  }
  return { ok: true, info: "Le hemos dado 24 h más y se lo hemos dicho." };
}

/** Plazo vencido: cancelar. Lo que no se entregó vuelve al saldo libre (lo ya aprobado y pagado se mantiene). */
export async function cancelCollabOrg(input: { campaign_id: string }): Promise<CollabResult> {
  const p = z.object({ campaign_id: uuid }).safeParse(input);
  if (!p.success) return fail("Datos no válidos.");
  const g = await orgGuard({ campaignId: p.data.campaign_id }, "money");
  if (!g.ok) return fail(g.error);
  const admin = createAdminClient();
  const { data: a } = await admin.from("campaign_applications").select("stage_expired_at, stage_due_at, status, campaigns(status)").eq("campaign_id", p.data.campaign_id).maybeSingle();
  if ((a?.campaigns as { status: string } | null)?.status === "paused") return fail("La campaña está en pausa: el plazo del creador no corre. Reanúdala o cancélala desde la campaña.");
  const late = !!a && a.status === "accepted" && (!!a.stage_expired_at || (!!a.stage_due_at && new Date(a.stage_due_at) <= new Date()));
  if (!late) return fail("Solo se puede cancelar cuando el creador se ha pasado del plazo.");
  const r = await closeCampaign({ id: g.s.userId, name: g.s.profile.full_name || g.s.email, email: g.s.email }, "org", p.data.campaign_id, "El creador no entregó a tiempo: colaboración cancelada. Lo ya aprobado se mantiene.");
  if (!r.ok) return fail(r.error ?? "No se ha podido cancelar.");
  refresh(p.data.campaign_id);
  return { ok: true, info: "Colaboración cancelada. Lo ya aprobado se mantiene y lo que no entregó vuelve a tu saldo libre." };
}
