import { Banner, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import { PasswordChange } from "@/components/app/PasswordChange";
import { hasPasswordSet } from "@/lib/password-actions";

export default async function ArtistAccount() {
  const s = await requireRole("artist");
  const hasPassword = await hasPasswordSet();
  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle={s.email} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <SectionTitle icon="shield">Contraseña</SectionTitle>
          <PasswordChange hasPassword={hasPassword} />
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
