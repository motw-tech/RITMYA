/** Proveedores de acceso con redes (OAuth vía Supabase) y textos de la pantalla de acceso. Sin dependencias de servidor. */
import { isMediaUrl } from "@/lib/site-content";

export { isMediaUrl };

export type OAuthProvider = "google" | "apple" | "facebook" | "discord" | "twitch" | "spotify" | "twitter";

export interface AuthContent {
  providers: OAuthProvider[]; // en el orden en que se muestran
  icons: Partial<Record<OAuthProvider, string>>; // logo por proveedor (URL); vacío = icono por defecto
  headline: string; // "COBRA POR"
  highlight: string; // "TUS VÍDEOS" (en color)
  cta_label: string; // "ENTRAR"
  login_title: string; // "Entrar"
  login_subtitle: string; // "para continuar a Ritmya"
  signup_title: string;
  signup_subtitle: string;
  age_note: string; // "Solo pueden cobrar mayores de 18 años."
}

/** Textos de la pantalla de acceso: nombre del campo en el admin, máximo de caracteres y si es obligatorio (formulario y servidor). */
export type AuthTextKey = "headline" | "highlight" | "cta_label" | "age_note" | "login_title" | "login_subtitle" | "signup_title" | "signup_subtitle";
export const AUTH_TEXT_FIELDS: Record<AuthTextKey, { label: string; max: number; required?: boolean }> = {
  headline: { label: "Titular, primera línea", max: 40 },
  highlight: { label: "Titular, segunda línea (en color)", max: 40 },
  cta_label: { label: "Botón grande", max: 30, required: true },
  age_note: { label: "Nota de edad (pie)", max: 120 },
  login_title: { label: "Tarjeta de entrar: título", max: 40, required: true },
  login_subtitle: { label: "Tarjeta de entrar: subtítulo", max: 80 },
  signup_title: { label: "Tarjeta de registro: título", max: 40, required: true },
  signup_subtitle: { label: "Tarjeta de registro: subtítulo", max: 80 },
};

export const OAUTH_PROVIDERS: { id: OAuthProvider; label: string; note: string }[] = [
  { id: "google", label: "Google", note: "El más usado. Gratis; se configura en Google Cloud Console." },
  { id: "discord", label: "Discord", note: "Muy usado por creadores. Se configura en el portal de desarrolladores de Discord." },
  { id: "apple", label: "Apple", note: "Requiere cuenta de Apple Developer (99 $/año)." },
  { id: "facebook", label: "Facebook", note: "Cuenta de Meta for Developers; es la vía de Meta, no permite entrar con Instagram como tal." },
  { id: "twitch", label: "Twitch", note: "Para streamers." },
  { id: "spotify", label: "Spotify", note: "Puede encajar con artistas." },
  { id: "twitter", label: "X (Twitter)", note: "Requiere app en el portal de desarrolladores de X." },
];

export const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  facebook: "Facebook",
  discord: "Discord",
  twitch: "Twitch",
  spotify: "Spotify",
  twitter: "X",
};

/**
 * Los logos por defecto se dibujan en el propio proyecto (src/app/(auth)/ProviderIcon.tsx): la pantalla de acceso
 * no carga nada de CDNs de terceros. Los logos personalizados solo se aceptan del bucket "media" de Supabase
 * (isMediaUrl de site-content, la misma comprobación que el editor de la web).
 */

export const DEFAULT_AUTH: AuthContent = {
  providers: ["apple", "google", "discord"],
  icons: {},
  headline: "COBRA POR",
  highlight: "TUS VÍDEOS",
  cta_label: "ENTRAR",
  login_title: "Entrar",
  login_subtitle: "para continuar a Ritmya",
  signup_title: "Crear cuenta",
  signup_subtitle: "para empezar en Ritmya",
  age_note: "Solo pueden cobrar mayores de 18 años.",
};

/**
 * Proveedores que se enseñan en la pantalla de acceso: los elegidos en el admin que Supabase tiene activados (si no se
 * pudo comprobar, todos los elegidos). Si sale alguno y Apple está activado en Supabase, Apple va el primero aunque no
 * se haya elegido: App Store obliga a ofrecer «Iniciar sesión con Apple» cuando hay otro inicio de sesión de terceros.
 */
export function visibleProviders(chosen: OAuthProvider[], enabled: Set<OAuthProvider> | null): OAuthProvider[] {
  if (!enabled) return chosen;
  const list = chosen.filter((p) => enabled.has(p));
  if (!list.length || !enabled.has("apple")) return list;
  return ["apple", ...list.filter((p) => p !== "apple")];
}

/** Logo personalizado del proveedor (solo si es del bucket media); undefined = logo por defecto. */
export const providerIcon = (auth: AuthContent, p: OAuthProvider) => (isMediaUrl(auth.icons?.[p]) ? auth.icons?.[p] : undefined);
