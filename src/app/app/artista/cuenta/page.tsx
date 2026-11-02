import { Banner, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import { PasswordForm } from "./PasswordForm";

export default async function ArtistAccount() {
  const s = await requireRole("artist");
  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle={s.email} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <SectionTitle icon="shield">Contraseña</SectionTitle>
          <p className="mb-3 text-sm text-white/60">Entraste con un enlace de acceso. Crea una contraseña para poder entrar cuando quieras desde la web.</p>
          <PasswordForm />
        </Panel>
        <Panel>
          <SectionTitle icon="logout">Sesión</SectionTitle>
          <form action={signOut}>
            <button className="btn-secondary">Cerrar sesión</button>
          </form>
        </Panel>
      </div>
    </>
  );
}
