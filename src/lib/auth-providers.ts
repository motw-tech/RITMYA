/** Proveedores de acceso con redes (OAuth vía Supabase). Sin dependencias de servidor. */

export type OAuthProvider = "google" | "apple" | "facebook" | "discord" | "twitch" | "spotify" | "twitter";

export interface AuthContent {
  providers: OAuthProvider[]; // en el orden en que se muestran
}

export const OAUTH_PROVIDERS: { id: OAuthProvider; label: string; note: string }[] = [
  { id: "google", label: "Google", note: "El más usado. Gratis; se configura en Google Cloud Console." },
  { id: "apple", label: "Apple", note: "Requiere cuenta de Apple Developer (99 $/año)." },
  { id: "facebook", label: "Facebook", note: "Cuenta de Meta for Developers; es la vía de Meta, no permite entrar con Instagram como tal." },
  { id: "discord", label: "Discord", note: "Útil para creadores de gaming." },
  { id: "twitch", label: "Twitch", note: "Para streamers." },
  { id: "spotify", label: "Spotify", note: "Puede encajar con artistas." },
  { id: "twitter", label: "X (Twitter)", note: "Requiere app en el portal de desarrolladores de X." },
];

export const DEFAULT_AUTH: AuthContent = { providers: ["google"] };
