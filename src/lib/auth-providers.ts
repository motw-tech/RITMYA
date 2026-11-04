/** Proveedores de acceso con redes (OAuth vía Supabase) y textos de la pantalla de acceso. Sin dependencias de servidor. */

export type OAuthProvider = "google" | "apple" | "facebook" | "discord" | "twitch" | "spotify" | "twitter";

export interface AuthContent {
  providers: OAuthProvider[]; // en el orden en que se muestran
  icons: Partial<Record<OAuthProvider, string>>; // logo por proveedor (URL); vacío = icono por defecto
  headline: string; // "COBRA POR"
  highlight: string; // "TUS VÍDEOS" (en color)
  cta_label: string; // "ENTRAR"
  login_title: string; // "Entrar"
  login_subtitle: string; // "para continuar a Viralizamos"
  signup_title: string;
  signup_subtitle: string;
  age_note: string; // "Solo pueden cobrar mayores de 18 años."
}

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
 * no carga nada de CDNs de terceros. Los logos personalizados solo se aceptan del bucket "media" de Supabase.
 */
export const MEDIA_PREFIX = () => `${(process.env.NEXT_PUBLIC_SUPABASE_URL || "").replace(/\/$/, "")}/storage/v1/object/public/media/`;
export const isMediaUrl = (url: string | undefined | null): url is string => !!url && !!process.env.NEXT_PUBLIC_SUPABASE_URL && url.startsWith(MEDIA_PREFIX()) && !url.includes("..");

export const DEFAULT_AUTH: AuthContent = {
  providers: ["google", "discord"],
  icons: {},
  headline: "COBRA POR",
  highlight: "TUS VÍDEOS",
  cta_label: "ENTRAR",
  login_title: "Entrar",
  login_subtitle: "para continuar a Viralizamos",
  signup_title: "Crear cuenta",
  signup_subtitle: "para empezar en Viralizamos",
  age_note: "Solo pueden cobrar mayores de 18 años.",
};

/** Logo personalizado del proveedor (solo si es del bucket media); undefined = logo por defecto. */
export const providerIcon = (auth: AuthContent, p: OAuthProvider) => (isMediaUrl(auth.icons?.[p]) ? auth.icons?.[p] : undefined);
