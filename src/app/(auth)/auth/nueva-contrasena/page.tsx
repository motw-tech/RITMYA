import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth";
import { NewPasswordForm } from "./NewPasswordForm";

export const metadata: Metadata = { title: "Nueva contraseña", robots: { index: false, follow: false } };

/** Destino del enlace de recuperación: con la sesión que abre el enlace, se fija la contraseña nueva. */
export default async function NuevaContrasenaPage() {
  const user = await getAuthUser();
  if (!user) redirect("/recuperar");
  return <NewPasswordForm email={user.email ?? ""} />;
}
