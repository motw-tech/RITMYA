"use server";
import { requireRole } from "@/lib/auth";
import { accessLinkFor } from "@/lib/admin-users";

/** Enlace de acceso de un solo uso para cualquier usuario (creador o miembro de organización). */
export async function generateAccessLink(email: string, next = "/app"): Promise<{ ok: boolean; link?: string; error?: string }> {
  await requireRole("admin");
  try {
    return { ok: true, link: await accessLinkFor(email, next) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}
