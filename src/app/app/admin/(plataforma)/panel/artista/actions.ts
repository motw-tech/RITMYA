"use server";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";
import { ARTIST_HELP_KEY, artistHelpSchema } from "@/lib/artist-help";

/** Guarda la ayuda del panel del artista (#249): con «Cambiar parámetros», antes → después y sin pisar otra versión (#303). */
export async function saveArtistHelp(input: unknown, version: string | null): Promise<{ ok: boolean; error?: string; version?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const p = artistHelpSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
  const r = await saveConfig(ARTIST_HELP_KEY, p.data, s.userId, {
    expectedUpdatedAt: version,
    description: "Panel del artista: ayuda y preguntas frecuentes",
    revalidate: [["/app/artista/ayuda"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt } : { ok: false, error: r.error };
}
