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
