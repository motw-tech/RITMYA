import "server-only";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, toJson } from "@/lib/db";
import { hitLimit } from "@/lib/rate-limit";
import { audit } from "@/lib/audit";
import { getCampaignFlow } from "@/lib/campaign-settings";

/**
 * Revisión manual de la publicación (#291) por la organización o el admin: cuando la verificación automática no
 * puede comprobarlo todo (o no hay Apify), quien aprobó el borrador confirma que el vídeo publicado es correcto.
 * Las acciones de servidor comprueban antes rol y pertenencia.
 */
export type PublicationDecision = { video_id: string; ok: boolean; note?: string; expected_url?: string | null; expected_status?: string | null };

export async function decidePublication(by: "org" | "admin", actorId: string, input: PublicationDecision): Promise<{ ok: boolean; error?: string; info?: string }> {
  // expected_url / expected_status: el enlace y el estado que vio quien decide (G1). Si han cambiado, no se decide.
  const p = z
    .object({ video_id: z.string().uuid(), ok: z.boolean(), note: z.string().trim().max(500).optional(), expected_url: z.string().max(400).nullish(), expected_status: z.enum(["submitted", "failed"]).nullish() })
    .safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos." };
  if (!p.data.ok && (p.data.note ?? "").length < 3) return { ok: false, error: "Escribe qué falla: lo verá el creador." };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("verify_publication", {
    p_video: p.data.video_id,
    p_actor: actorId,
    p_by: by,
    p_ok: p.data.ok,
    p_checks: toJson({ manual: true, by, at: new Date().toISOString() }),
    p_note: p.data.note || null,
    p_published_at: null,
    p_expected_url: p.data.expected_url ?? undefined,
    p_expected_status: p.data.expected_status ?? undefined,
  });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { creator_id: string; campaign_id: string; paid: boolean; price_cents: number; no_balance?: boolean };
  const [{ data: u }, { data: c }, flow] = await Promise.all([admin.auth.admin.getUserById(r.creator_id), admin.from("campaigns").select("name").eq("id", r.campaign_id).maybeSingle(), getCampaignFlow()]);
  const { PAYMENT_PENDING_TEXT, notifyPublicationWithoutBalance } = await import("@/lib/views");
  // Verificada sin saldo de la organización: el pago queda pendiente (aviso único a la organización y a Ritmya).
  if (p.data.ok && r.no_balance) await notifyPublicationWithoutBalance(p.data.video_id);
  const email = u?.user?.email;
  if (email) {
    await sendEmail(
      p.data.ok
        ? simpleMail(email, `Publicación verificada · ${c?.name ?? "campaña"}`, `Tu vídeo publicado en «${c?.name ?? "la campaña"}» está verificado.${r.paid ? " El pago ya está en tu saldo." : r.no_balance ? ` ${PAYMENT_PENDING_TEXT}` : ""} Seguiremos sus views durante ${flow.bonus_day} días.`, { label: "Mis vídeos", href: `${siteUrl()}/app/creador/videos` })
        : simpleMail(email, `Revisa tu publicación · ${c?.name ?? "campaña"}`, `Tu vídeo publicado en «${c?.name ?? "la campaña"}» no cumple: ${p.data.note}. Corrígelo y pega el enlace de nuevo desde Mis campañas → Pendientes de publicar.`, { label: "Mis campañas", href: `${siteUrl()}/app/creador/mis-campanas?apartado=pendientes` }),
    );
  }
  // Con pay_on = 'publication' verificar = cargar: la organización recibe el aviso del cargo y de la bolsa (#304).
  if (r.paid) {
    const { notifyPublicationCharge } = await import("@/lib/campaign-flow");
    await notifyPublicationCharge(r.campaign_id, r.price_cents, by);
  }
  revalidatePath("/app/artista", "layout");
  revalidatePath(`/app/admin/campanas/${r.campaign_id}`);
  revalidatePath("/app/creador", "layout");
  return {
    ok: true,
    info: p.data.ok
      ? `Publicación verificada.${r.paid ? " Pago hecho al creador." : r.no_balance ? " La organización no tiene saldo: el pago queda pendiente y se hará en cuanto lo tenga." : ""}`
      : "Se lo hemos enviado al creador.",
  };
}

const RECHECK_TEXT: Record<string, string> = {
  verified: "Comprobado: todo correcto.",
  failed: "No cumple: se lo hemos enviado al creador.",
  review: "No se ha podido comprobar todo: revísalo a mano.",
  waiting: "Todavía no vemos el vídeo publicado; lo volveremos a intentar.",
  skipped: "Este enlace ya no está pendiente.",
};

/**
 * Cada comprobación del enlace lanza una ejecución de Apify (#327): como mucho una por minuto y 10 al día por vídeo,
 * la pida quien la pida («Comprobar ahora» de la organización o del admin, o el creador al pegar el enlace).
 * Devuelve null si se puede o el mensaje de espera.
 */
export const CHECK_LIMITS = { minute: { max: 1, window: 60 }, day: { max: 10, window: 86_400 } } as const;
export async function publicationCheckBlocked(videoId: string): Promise<string | null> {
  if (!(await hitLimit(`publication-check:min:${videoId}`, CHECK_LIMITS.minute))) return "Este enlace se acaba de comprobar. Espera un minuto antes de volver a intentarlo.";
  if (!(await hitLimit(`publication-check:day:${videoId}`, CHECK_LIMITS.day))) return "Este enlace ya se ha comprobado muchas veces hoy: lo volveremos a intentar automáticamente o puedes revisarlo a mano.";
  return null;
}

/** Vuelve a lanzar la comprobación automática (Apify) de un enlace pendiente. */
export async function recheckPublication(videoId: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const blocked = await publicationCheckBlocked(videoId);
  if (blocked) return { ok: false, error: blocked };
  const { verifyPublication } = await import("@/lib/views");
  const r = await verifyPublication(videoId);
  revalidatePath("/app/artista", "layout");
  if (r.result === "error") return { ok: false, error: r.notes.join(" ") };
  return { ok: true, info: `${RECHECK_TEXT[r.result]}${r.notes.length && r.result !== "skipped" ? ` ${r.notes.join(" ")}` : ""}` };
}

/** Views anotadas a mano por el admin (sin Apify o si la red no las da). */
export async function recordManualViews(actorId: string, input: { video_id: string; views: number | null; removed?: boolean }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const p = z.object({ video_id: z.string().uuid(), views: z.number().int().min(0).max(10_000_000_000).nullable(), removed: z.boolean().optional() }).safeParse(input);
  if (!p.success) return { ok: false, error: "Indica las views." };
  const found = !p.data.removed;
  if (found && p.data.views == null) return { ok: false, error: "Indica las views." };
  const admin = createAdminClient();
  // Views anteriores, para dejar en Actividad el antes → después (#315): las manuales deciden el bonus.
  const { data: before } = await admin.from("campaign_videos").select("views, publication_status, creator_id").eq("id", p.data.video_id).maybeSingle();
  const { data, error } = await admin.rpc("record_video_metrics", { p_video: p.data.video_id, p_found: found, p_views: found ? p.data.views : null, p_likes: null, p_comments: null, p_shares: null, p_source: "manual", p_raw: null, p_actor: actorId });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { campaign_id: string; removed: boolean; payment_dropped?: boolean; price_cents?: number | null; bonus_in_play?: boolean };
  // Retirado a mano: el creador recibe el mismo aviso que con la medición automática (G6).
  if (r.removed) {
    const { notifyPublicationRemoved } = await import("@/lib/views");
    await notifyPublicationRemoved(p.data.video_id, r);
  }
  await audit(actorId, "video.views_manual", "campaign", r.campaign_id, {
    video: p.data.video_id,
    creator_id: before?.creator_id ?? undefined,
    before: { views: before?.views ?? null, publication_status: before?.publication_status ?? null },
    after: { views: found ? p.data.views : (before?.views ?? null), publication_status: r.removed ? "removed" : (before?.publication_status ?? null) },
  });
  revalidatePath(`/app/admin/campanas/${r.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: r.removed ? "Marcado como retirado de la red." : "Views guardadas." };
}

/**
 * «No es otra cuenta» (revisión final, A7): el admin quita la marca author_mismatch_at de un vídeo cuando la lectura
 * de la publicación se equivocó de autor. Su dinero deja de estar retenido (earning_on_hold). Con el motivo en
 * Actividad (video.author_mismatch_cleared).
 */
export async function clearAuthorMismatch(actorId: string, input: { video_id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const p = z.object({ video_id: z.string().uuid(), note: z.string().trim().min(3).max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe por qué no es de otra cuenta (mínimo 3 caracteres)." };
  const { data, error } = await createAdminClient()
    .from("campaign_videos")
    .update({ author_mismatch_at: null })
    .eq("id", p.data.video_id)
    .not("author_mismatch_at", "is", null)
    .select("campaign_id, creator_id")
    .maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!data) return { ok: false, error: "Este vídeo no está marcado como de otra cuenta." };
  await audit(actorId, "video.author_mismatch_cleared", "campaign_video", p.data.video_id, { note: p.data.note, campaign_id: data.campaign_id, creator_id: data.creator_id });
  revalidatePath(`/app/admin/campanas/${data.campaign_id}`);
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: "Quitada la marca de «otra cuenta»: su dinero deja de estar retenido." };
}

/**
 * Restaurar una publicación marcada como retirada por error (p. ej. un fallo puntual de la red al medir): vuelve a
 * verificada y, si el bonus se anuló por la retirada y su día no ha pasado, se reabre (verify_publication del admin
 * sobre un vídeo 'removed'; queda en Actividad con el motivo).
 */
export async function restorePublication(actorId: string, input: { video_id: string; note: string }): Promise<{ ok: boolean; error?: string; info?: string }> {
  const p = z.object({ video_id: z.string().uuid(), note: z.string().trim().min(3).max(500) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Escribe por qué se restaura la publicación." };
  const admin = createAdminClient();
  const { data: v, error: readError } = await admin.from("campaign_videos").select("publication_status").eq("id", p.data.video_id).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  if (v?.publication_status !== "removed") return { ok: false, error: "Este vídeo no está marcado como retirado." };
  const { data, error } = await admin.rpc("verify_publication", {
    p_video: p.data.video_id,
    p_actor: actorId,
    p_by: "admin",
    p_ok: true,
    p_checks: null,
    p_note: p.data.note,
    p_published_at: null,
    p_expected_status: "removed",
  });
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const r = data as { campaign_id: string; restored?: boolean; bonus_reopened?: boolean; paid?: boolean; no_balance?: boolean; price_cents?: number };
  if (!r.restored) return { ok: false, error: "Este vídeo no está marcado como retirado." };
  // Sin pagar todavía (la retirada quitó el pago pendiente, G7): pagado ahora o pendiente de saldo otra vez.
  if (r.paid) {
    const { notifyPublicationCharge } = await import("@/lib/campaign-flow");
    await notifyPublicationCharge(r.campaign_id, r.price_cents ?? 0, "admin");
  }
  if (r.no_balance) {
    const { notifyPublicationWithoutBalance } = await import("@/lib/views");
    await notifyPublicationWithoutBalance(p.data.video_id);
  }
  revalidatePath(`/app/admin/campanas/${r.campaign_id}`);
  revalidatePath("/app/artista", "layout");
  revalidatePath("/app/creador", "layout");
  return { ok: true, info: `Publicación restaurada.${r.bonus_reopened ? " El bonus vuelve a estar en juego." : ""}${r.paid ? " Pago pendiente hecho al creador." : r.no_balance ? " El pago al creador queda pendiente de saldo de la organización." : ""}` };
}
