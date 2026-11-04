import { Banner, Panel, SectionTitle } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import { PasswordChange } from "@/components/app/PasswordChange";
import { EmailChange } from "@/components/app/EmailChange";

export default async function ArtistAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const s = await requireRole("artist");
  // Datos de acceso de la cuenta mostrada (en modo vista, los de la persona observada, no los del admin).
  const [access, sp] = await Promise.all([getAccountAuth(s), searchParams]);
  const emailStatus = sp.email === "confirmado" || sp.email === "pendiente" ? sp.email : undefined;
  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle={access.email} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <SectionTitle icon="shield">Contraseña</SectionTitle>
          <PasswordChange hasPassword={access.hasPassword} />
        </Panel>
        <Panel>
          <SectionTitle icon="user">Email</SectionTitle>
          <EmailChange email={access.email} provider={access.provider} hasPassword={access.hasPassword} status={emailStatus} />
        </Panel>
        <Panel>
          <SectionTitle icon="logout">Sesión</SectionTitle>
          <form action={signOut}>
            <button className="btn-secondary">{s.viewingAs ? "Volver al admin" : "Cerrar sesión"}</button>
          </form>
        </Panel>
      </div>
    </>
  );
}
