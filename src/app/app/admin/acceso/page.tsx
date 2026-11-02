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
      <PageTitle title="Registro y acceso" intro="La pantalla de entrar y registro: textos, con qué redes se puede acceder (además del email) y sus logos." />
      <AuthForm initial={auth} callbackUrl={`${site}/auth/callback`} />
    </>
  );
}
