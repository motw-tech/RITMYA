"use server";
import { z } from "zod";
import { saveConfig } from "@/lib/config-write";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { AUTH_TEXT_FIELDS, isMediaUrl, OAUTH_PROVIDERS, type AuthContent, type AuthTextKey } from "@/lib/auth-providers";
import { mediaPathFromUrl } from "@/lib/site-content";
import { collectMedia } from "@/lib/web-editor";
import { deleteUnreferenced } from "@/app/app/admin/web/_shared/media-cleanup";

const ids = OAUTH_PROVIDERS.map((p) => p.id) as [string, ...string[]];
// Logos personalizados: solo archivos del bucket media de Supabase (nada de dominios de terceros).
const url = z.string().url().refine(isMediaUrl, { message: "El logo tiene que subirse desde aquí (bucket media)." }).optional().or(z.literal(""));
// Textos con los mismos límites que el formulario (AUTH_TEXT_FIELDS) y errores con el nombre del campo.
const text = (k: AuthTextKey) => {
  const { label, max, required } = AUTH_TEXT_FIELDS[k];
  const base = z.string(`${label}: falta el texto.`).trim().max(max, `${label}: máximo ${max} caracteres.`);
  return required ? base.min(1, `${label}: no puede quedar vacío.`) : base;
};
const schema = z.object({
  providers: z.array(z.enum(ids)).max(ids.length),
  icons: z.record(z.enum(ids), url),
  headline: text("headline"),
  highlight: text("highlight"),
  cta_label: text("cta_label"),
  login_title: text("login_title"),
  login_subtitle: text("login_subtitle"),
  signup_title: text("signup_title"),
  signup_subtitle: text("signup_subtitle"),
  age_note: text("age_note"),
});

/**
 * Pantalla de entrar y registro: con «Cambiar parámetros», antes → después y sin pisar otra versión (#303).
 * Después de guardar se borran los logos que dejan de usarse (los de la versión anterior y los subidos en esta
 * edición que se han vuelto a quitar), solo si ninguna otra clave de config los usa (#360), como en el editor de la web.
 */
export async function saveAuth(input: unknown, version: string | null, uploaded: string[] = []): Promise<{ ok: boolean; error?: string; version?: string; fieldErrors?: Record<string, string> }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] ??= i.message;
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos", fieldErrors };
  }
  const icons = Object.fromEntries(Object.entries(parsed.data.icons).filter(([, v]) => v)) as AuthContent["icons"];
  const value = { ...parsed.data, icons } as AuthContent;
  const { data: before } = await createAdminClient().from("config").select("value").eq("key", "public.auth").maybeSingle();
  const r = await saveConfig("public.auth", value, s.userId, { expectedUpdatedAt: version, revalidate: [["/", "layout"]] });
  if (!r.ok) return { ok: false, error: r.error };
  const candidates = collectMedia(before?.value);
  for (const u of z.array(z.string().max(600)).max(50).catch([]).parse(uploaded)) {
    const p = mediaPathFromUrl(u);
    if (p) candidates.add(p);
  }
  await deleteUnreferenced(candidates);
  return { ok: true, version: r.updatedAt };
}
