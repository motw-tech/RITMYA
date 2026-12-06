"use server";
import { revalidatePath, updateTag } from "next/cache";
import { requireRole } from "@/lib/auth";
import { retryLoggedEmail } from "@/lib/email";
import { HEALTH_TAG } from "@/lib/health";
import { audit } from "@/lib/audit";
import { permissionError } from "@/lib/admin-permissions";
import { z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

/** Reintenta un correo fallido del registro de envíos (#172). */
export async function retryEmail(id: number): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.number().int().positive().safeParse(id);
  if (!p.success) return { error: "Identificador no válido." };
  const r = await retryLoggedEmail(p.data);
  await audit(s.userId, "email.retry", "email_log", String(p.data), { sent: r.ok, error: r.error ?? null });
  revalidatePath("/app/admin");
  return r.ok ? { ok: true } : { error: r.error ?? "No se pudo enviar." };
}

/** Invalida la comprobación de configuración guardada (5 min) y la vuelve a hacer. */
export async function recheckHealth(): Promise<void> {
  await requireRole("admin");
  updateTag(HEALTH_TAG);
  revalidatePath("/app/admin");
}

/** Marca como revisada una nota interna de una publicación aprobada con dudas (AD4, 06/12/2026). */
export async function resolvePublicationNote(id: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.string().uuid().safeParse(id);
  if (!p.success) return { error: "Identificador no válido." };
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { error } = await createAdminClient().from("publication_admin_notes").update({ resolved_at: new Date().toISOString(), resolved_by: s.userId }).eq("id", p.data).is("resolved_at", null);
  if (error) return { error: "No se ha podido guardar." };
  await audit(s.userId, "publication_note.resolve", "publication_admin_note", p.data);
  revalidatePath("/app/admin");
  return { ok: true };
}

/** Cierra una denuncia (App Store 1.2) con una nota breve de lo que se ha hecho. */
export async function resolveReport(id: string, resolution: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = z.object({ id: z.string().uuid(), resolution: z.string().trim().max(500) }).safeParse({ id, resolution });
  if (!p.success) return { error: "Datos no válidos." };
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { error } = await createAdminClient().from("reports").update({ handled_at: new Date().toISOString(), handled_by: s.userId, resolution: p.data.resolution || null }).eq("id", p.data.id).is("handled_at", null);
  if (error) return { error: "No se ha podido cerrar la denuncia." };
  await audit(s.userId, "report.resolve", "report", p.data.id, { resolution: p.data.resolution || null });
  revalidatePath("/app/admin");
  return { ok: true };
}
