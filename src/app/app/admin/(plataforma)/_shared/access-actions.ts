"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { accessLinkFor } from "@/lib/admin-users";
import { safeNext } from "@/lib/safe-next";

const schema = z.object({ email: z.string().trim().email().max(254), next: z.string().max(512).optional() });

/** Enlace de acceso de un solo uso para un creador o un miembro de organización (nunca admins). Queda auditado. */
export async function generateAccessLink(email: string, next = "/app", kind: "access" | "password" = "access"): Promise<{ ok: boolean; link?: string; error?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "access.links");
  if (denied) return { ok: false, error: denied };
  const p = schema.safeParse({ email, next });
  if (!p.success) return { ok: false, error: "Email no válido." };
  try {
    return { ok: true, link: await accessLinkFor(p.data.email, safeNext(p.data.next), s.userId, kind === "password" ? "password" : "access") };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}
