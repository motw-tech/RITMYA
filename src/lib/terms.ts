import "server-only";
import { getLegalVersion } from "@/lib/config";

/**
 * Versión vigente de los términos y la política de privacidad (/legal) (#334): fecha y hora de la última publicación
 * (las aceptaciones antiguas guardaron solo la fecha; ver terms-version.ts). La sube sola cada publicación desde Admin → Web → Legal (o un cambio de los textos por defecto: ver
 * LEGAL_DEFAULTS_UPDATED_AT). A quien tenga otra versión guardada se le vuelve a pedir la aceptación al entrar.
 * null = no se ha podido leer (no se pide la aceptación por un fallo puntual).
 */
export const getTermsVersion = getLegalVersion;

/** ¿Tiene que volver a aceptar? (versión guardada distinta de la vigente). */
export async function termsPending(saved: string | null | undefined): Promise<boolean> {
  const current = await getTermsVersion();
  return current != null && saved !== current;
}
