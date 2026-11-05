import type { Metadata } from "next";
import { RecoverForm } from "./RecoverForm";
import { authCodeEs } from "@/lib/auth-errors";

export const metadata: Metadata = { title: "Recuperar contraseña", robots: { index: false, follow: false } };

/**
 * "¿Has olvidado tu contraseña?": pide el email y envía un enlace para crear una nueva. `?caducado=1`: se llegó a
 * /auth/nueva-contrasena sin un enlace de recuperación reciente (#306). `?error=`: falló el enlace de recuperación.
 */
export default async function RecuperarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { caducado, error } = await searchParams;
  // `?error=`: el enlace de recuperación falló en /auth/callback (caducado, abierto en otro navegador…). Solo códigos
  // conocidos: nunca se pinta texto de la URL.
  const notice = error
    ? (authCodeEs(error) ?? authCodeEs("enlace"))
    : caducado === "1"
      ? "Para crear una contraseña nueva sin escribir la actual necesitas un enlace de recuperación reciente. Pídelo aquí o, si ya has entrado, cámbiala desde tu cuenta."
      : undefined;
  return <RecoverForm notice={notice} />;
}
