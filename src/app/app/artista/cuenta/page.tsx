import { Banner, Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { PasswordChange } from "@/components/app/PasswordChange";
import { EmailChange } from "@/components/app/EmailChange";
import { SignOutEverywhere } from "@/components/app/SignOutEverywhere";
import { createAdminClient } from "@/lib/supabase/admin";
import { DeleteArtistAccount } from "./DeleteArtistAccount";

export default async function ArtistAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const s = await requireRole("artist");
  // Datos de acceso de la cuenta mostrada (en modo vista, los de la persona observada, no los del admin).
  const [access, sp] = await Promise.all([getAccountAuth(s), searchParams]);
  const emailStatus = sp.email === "confirmado" || sp.email === "pendiente" ? sp.email : undefined;
  // ¿Es la única persona activa de alguna de sus organizaciones? (al borrar la cuenta, esa organización se pausa)
  const admin = createAdminClient();
  const { data: mine } = await admin.from("organization_members").select("org_id").eq("user_id", s.userId).eq("status", "active");
  const orgIds = (mine ?? []).map((m) => m.org_id);
  const { data: teams } = orgIds.length ? await admin.from("organization_members").select("org_id").in("org_id", orgIds).eq("status", "active") : { data: [] };
  const alone = orgIds.some((id) => (teams ?? []).filter((t) => t.org_id === id).length <= 1);
  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle={access.email} />
      {s.viewingAs ? (
        // En modo vista no se cambia la contraseña ni el email de nadie, y «salir» solo sale del modo vista (#241).
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel>
            <SectionTitle icon="shield">Acceso</SectionTitle>
            <Notice tone="info" title="Modo vista">Estás viendo la cuenta de {access.email}: {access.hasPassword ? "tiene contraseña" : "aún no tiene contraseña"} y entra con {access.provider === "email" ? "email" : access.provider}. La contraseña y el email solo los cambia la propia persona.</Notice>
          </Panel>
          <Panel>
            <SectionTitle icon="logout">Modo vista</SectionTitle>
            <form action={stopViewAs}>
              <button className="btn-secondary min-h-11">Volver al admin</button>
            </form>
          </Panel>
        </div>
      ) : (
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
              <button className="btn-secondary min-h-11">Cerrar sesión</button>
            </form>
            <p className="help mt-2">Solo en este navegador.</p>
            <div className="mt-3">
              <SignOutEverywhere />
            </div>
          </Panel>
          <Panel>
            <SectionTitle icon="trash">Borrar la cuenta</SectionTitle>
            <p className="help mb-3">Borra tu cuenta y tus datos personales. Las campañas y los movimientos de tu organización se conservan el tiempo que exige la ley.</p>
            <DeleteArtistAccount hasPassword={access.hasPassword} alone={alone} />
          </Panel>
        </div>
      )}
    </>
  );
}
