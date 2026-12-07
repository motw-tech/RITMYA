"use server";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { saveConfig } from "@/lib/config-write";
import { ARTIST_HELP_KEY, ARTIST_HELP_VERSION, artistHelpSchema } from "@/lib/artist-help";

/** Guarda la ayuda del panel del artista (#249): con «Cambiar parámetros», antes → después y sin pisar otra versión (#303). */
export async function saveArtistHelp(input: unknown, version: string | null): Promise<{ ok: boolean; error?: string; version?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "config.edit");
  if (denied) return { ok: false, error: denied };
  const p = artistHelpSchema.safeParse(input);
  if (!p.success) {
    // Con la fila: «Pregunta 3: Respuesta vacía» (la lista del formulario va en el mismo orden).
    const issue = p.error.issues[0];
    const [field, row] = issue?.path ?? [];
    const where = field === "faq" && typeof row === "number" ? `Pregunta ${row + 1}: ` : field === "intro" ? "Entradilla: " : "";
    return { ok: false, error: issue ? `${where}${issue.message}` : "Revisa los campos" };
  }
  // Con la versión de los textos: lo guardado ahora manda sobre los de por defecto (como el panel del creador, N6).
  const r = await saveConfig(ARTIST_HELP_KEY, { ...p.data, text_version: ARTIST_HELP_VERSION }, s.userId, {
    expectedUpdatedAt: version,
    description: "Panel del artista: ayuda y preguntas frecuentes",
    revalidate: [["/app/artista/ayuda"]],
  });
  return r.ok ? { ok: true, version: r.updatedAt } : { ok: false, error: r.error };
}
