"use server";
import { z } from "zod";
import { saveConfig } from "@/lib/config-write";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { isMediaUrl, OAUTH_PROVIDERS, type AuthContent } from "@/lib/auth-providers";
import { mediaPathFromUrl } from "@/lib/site-content";
import { collectMedia } from "@/lib/web-editor";
import { deleteUnreferenced } from "@/app/app/admin/web/_shared/media-cleanup";

const ids = OAUTH_PROVIDERS.map((p) => p.id) as [string, ...string[]];
// Logos personalizados: solo archivos del bucket media de Supabase (nada de dominios de terceros).
const url = z.string().url().refine(isMediaUrl, { message: "El logo tiene que subirse desde aquí (bucket media)." }).optional().or(z.literal(""));
const schema = z.object({
  providers: z.array(z.enum(ids)).max(ids.length),
  icons: z.record(z.enum(ids), url),
  headline: z.string().trim().max(40),
  highlight: z.string().trim().max(40),
  cta_label: z.string().trim().min(1, "Falta el texto del botón").max(30),
  login_title: z.string().trim().min(1).max(40),
  login_subtitle: z.string().trim().max(80),
  signup_title: z.string().trim().min(1).max(40),
  signup_subtitle: z.string().trim().max(80),
  age_note: z.string().trim().max(120),
});

/**
 * Pantalla de entrar y registro: con «Cambiar parámetros», antes → después y sin pisar otra versión (#303).
 * Después de guardar se borran los logos que dejan de usarse (los de la versión anterior y los subidos en esta
 * edición que se han vuelto a quitar), solo si ninguna otra clave de config los usa (#360), como en el editor de la web.
 */
export async function saveAuth(input: unknown, version: string | null, uploaded: string[] = []): Promise<{ ok: boolean; error?: string; version?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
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
