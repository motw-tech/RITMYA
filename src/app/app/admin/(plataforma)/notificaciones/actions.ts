"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { audit } from "@/lib/audit";
import { reportError } from "@/lib/db";
import { sendBroadcast, AUDIENCE_LABEL, type BroadcastAudience } from "@/lib/push/broadcast";
import { z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const schema = z
  .object({
    audience: z.enum(["creators_approved", "creators_all", "artists", "everyone", "one"]),
    email: z.string().trim().max(254).optional(),
    title: z.string().trim().min(3, "Escribe el título.").max(120, "Máximo 120 caracteres."),
    body: z.string().trim().max(400, "Máximo 400 caracteres.").optional(),
    // Solo rutas del panel: la app no abre enlaces de fuera desde una notificación.
    href: z.union([z.literal(""), z.string().trim().max(300).regex(/^\/app\/[^\s]*$/, "Una ruta del panel, que empiece por /app/ (p. ej. /app/creador/campanas).")]).optional(),
    save_notice: z.boolean(),
  })
  .refine((d) => d.audience !== "one" || z.string().email().safeParse(d.email).success, { path: ["email"], message: "Escribe un email válido." });

export type BroadcastFormInput = z.input<typeof schema>;

/** Ajustes → Notificaciones: manda una notificación push (y, si se quiere, un aviso en el panel) al público elegido. */
export async function sendAdminBroadcast(input: BroadcastFormInput): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const p = schema.safeParse(input);
  if (!p.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of p.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { error: "Revisa los campos marcados.", fieldErrors };
  }
  const d = p.data;
  try {
    const r = await sendBroadcast({ audience: d.audience as BroadcastAudience, email: d.email, title: d.title, body: d.body || null, href: d.href || null, saveNotice: d.save_notice });
    await audit(s.userId, "push.broadcast", "push", d.audience, { audience: d.audience, email: d.audience === "one" ? d.email : undefined, title: d.title, body: d.body || null, href: d.href || null, users: r.users, devices: r.devices, sent: r.sent, creator_notices: r.creatorNotices, org_notices: r.orgNotices });
    revalidatePath("/app/admin/notificaciones");
    if (r.skipped) return { ok: false, error: "Faltan las claves de APNs (APNS_KEY_ID / APNS_PRIVATE_KEY) en Vercel: no ha salido ningún push." + (r.creatorNotices || r.orgNotices ? " Los avisos del panel sí se han guardado." : "") };
    const parts = [`${AUDIENCE_LABEL[d.audience as BroadcastAudience]}: ${r.users} persona(s).`, `Push enviado a ${r.sent} de ${r.devices} iPhone(s).`];
    if (r.orgNotices) parts.push(`${r.orgNotices} aviso(s) de organización guardado(s): su push sale con cada aviso.`);
    if (r.creatorNotices) parts.push(`${r.creatorNotices} aviso(s) guardado(s) en el panel de los creadores.`);
    if (r.removed) parts.push(`${r.removed} iPhone(s) ya no tenían la app y se han quitado.`);
    return { ok: true, info: parts.join(" ") };
  } catch (e) {
    reportError("sendAdminBroadcast", e, { audience: d.audience });
    return { error: e instanceof Error && e.message.startsWith("No hay ninguna cuenta") ? e.message : "No se ha podido enviar. Inténtalo de nuevo." };
  }
}
