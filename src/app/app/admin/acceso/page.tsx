import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getAuthContent } from "@/lib/config";
import { AuthForm } from "./AuthForm";

export default async function Page() {
  await requireRole("admin");
  const auth = await getAuthContent();
  const site = process.env.NEXT_PUBLIC_SITE_URL || "https://viralizamos.vercel.app";
  return (
    <>
      <PageTitle title="Registro y acceso" intro="Con qué redes pueden registrarse y entrar los creadores y artistas, además del email con contraseña o enlace mágico." />
      <AuthForm initial={auth} callbackUrl={`${site}/auth/callback`} />
    </>
  );
}
