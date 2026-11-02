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

/** Iconos por defecto: la "G" multicolor oficial servida por Google y, para el resto, el logo de cada marca vía Simple Icons. Se pueden sustituir desde el admin. */
export const DEFAULT_ICONS: Record<OAuthProvider, string> = {
  google: "https://developers.google.com/identity/images/g-logo.png",
  apple: "https://cdn.simpleicons.org/apple/ffffff",
  facebook: "https://cdn.simpleicons.org/facebook/0866FF",
  discord: "https://cdn.simpleicons.org/discord/5865F2",
  twitch: "https://cdn.simpleicons.org/twitch/9146FF",
  spotify: "https://cdn.simpleicons.org/spotify/1DB954",
  twitter: "https://cdn.simpleicons.org/x/ffffff",
};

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

export const providerIcon = (auth: AuthContent, p: OAuthProvider) => auth.icons?.[p] || DEFAULT_ICONS[p];
