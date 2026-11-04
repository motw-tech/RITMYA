import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { hasRecovery } from "@/lib/recovery-cookie";
import { NewPasswordForm } from "./NewPasswordForm";

export const metadata: Metadata = { title: "Nueva contraseña", robots: { index: false, follow: false } };

/**
 * Destino del enlace de recuperación: con la sesión que abre el enlace, se fija la contraseña nueva. Solo si la
 * sesión viene de un enlace de recuperación reciente (#306); con una sesión normal se cambia en «Mi cuenta».
 */
export default async function NuevaContrasenaPage() {
  const user = await getAuthUser();
  if (!user) redirect("/recuperar");
  if (!(await hasRecovery(user.id))) redirect("/recuperar?caducado=1");
  return <NewPasswordForm email={user.email ?? ""} />;
}
