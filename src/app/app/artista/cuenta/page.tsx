import { Banner, Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { SubmitButton } from "@/components/app/SubmitButton";
import { PasswordChange } from "@/components/app/PasswordChange";
import { EmailChange } from "@/components/app/EmailChange";
import { SignOutEverywhere } from "@/components/app/SignOutEverywhere";
import { createAdminClient } from "@/lib/supabase/admin";
import Link from "next/link";
import { MEMBER_ROLE_LABEL } from "@/lib/org-types";
import { DeleteArtistAccount } from "./DeleteArtistAccount";
import { AppAccountMenu } from "./AppAccountMenu";
import { isAppRequest } from "@/lib/in-app";
import { getMyOrg, orgPendingCounts } from "@/lib/orgs";
import { getCommissions } from "@/lib/config";

export default async function ArtistAccount({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const s = await requireRole("artist");
  // ¿Es la única persona activa de alguna de sus organizaciones? (al borrar la cuenta, esa organización se pausa)
  const admin = createAdminClient();
  const teamsP = admin
    .from("organization_members")
    .select("org_id, role, organizations(name)")
    .eq("user_id", s.userId)
    .eq("status", "active")
    .then(async ({ data: mine }) => {
      const orgIds = (mine ?? []).map((m) => m.org_id);
      const { data: teams } = orgIds.length ? await admin.from("organization_members").select("org_id").in("org_id", orgIds).eq("status", "active") : { data: [] };
      return { mine, alone: orgIds.some((id) => (teams ?? []).filter((t) => t.org_id === id).length <= 1) };
    });
  // Todo a la vez: antes eran 4 tandas seguidas (revisión de la app, 11/12/2026). Datos de acceso de la cuenta
  // mostrada (en modo vista, los de la persona observada, no los del admin). En la app (especificación del
  // 20/11/2026), Cuenta es también el menú: desde aquí se llega a todo lo demás (organización y referidos).
  const [access, sp, inApp, appMenu, { mine, alone }] = await Promise.all([getAccountAuth(s), searchParams, isAppRequest(), Promise.all([getMyOrg(s), getCommissions()]), teamsP]);
  const [bundle, commissions] = inApp ? appMenu : [null, null];
  // «Hasta un N %» con el % de referidos de Parámetros, no fijo (L-UI4): el tramo más alto.
  // Avisos sin leer para la fila «Avisos» del menú de la app (UI-4). Si no se pueden leer, la fila sale sin cifra.
  const unread = inApp && bundle ? (await orgPendingCounts(bundle.org.id, s.userId, bundle.membership).catch(() => ({ unread: 0 }))).unread : 0;
  const referralPct = commissions ? Math.max(commissions.referral_artist_pct_1, commissions.referral_artist_pct_2, commissions.referral_artist_pct_3) : null;
  const emailStatus = sp.email === "confirmado" || sp.email === "pendiente" ? sp.email : undefined;
  return (
    <>
      {inApp ? (
        <>
          <h1 className="vz-app-h1 mb-5">Cuenta</h1>
          <AppAccountMenu org={bundle ? { id: bundle.org.id, name: bundle.org.name, type: bundle.org.type } : null} role={bundle?.membership.role ?? null} orgs={bundle?.orgs ?? []} viewing={!!s.viewingAs} referralPct={referralPct} unread={unread} />
          <h2 className="vz-app-h2 mb-3">Acceso</h2>
        </>
      ) : (
        <Banner icon="user" title="Cuenta" subtitle={access.email} />
      )}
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
              <SubmitButton className="btn-secondary min-h-11" pendingText="Volviendo…">Volver al admin</SubmitButton>
            </form>
          </Panel>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Mi cuenta (reunión del 09/11/2026): quién eres y con qué organización, acceso, sesión y, al final, borrar. */}
          <Panel>
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand/20 text-xl font-semibold text-brand">{(s.profile.full_name || access.email).trim().charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-semibold [overflow-wrap:anywhere]">{s.profile.full_name || access.email}</p>
                <p className="truncate text-sm text-subtle">{access.email} · entra con {access.provider === "email" ? "email y contraseña" : access.provider === "apple" ? "Apple" : access.provider === "google" ? "Google" : access.provider}</p>
              </div>
            </div>
            {(mine ?? []).length > 0 && (
              <ul className="mt-4 divide-y divide-border border-t border-border text-sm">
                {(mine ?? []).map((m) => (
                  <li key={m.org_id} className="flex items-center justify-between gap-3 py-3">
                    <span className="min-w-0 truncate">{(m.organizations as { name?: string } | null)?.name ?? "Organización"}</span>
                    <span className="flex shrink-0 items-center gap-3"><span className="rounded-full bg-foreground/[0.07] px-2.5 py-0.5 text-xs">{MEMBER_ROLE_LABEL[m.role as keyof typeof MEMBER_ROLE_LABEL] ?? m.role}</span><Link href="/app/artista/organizacion" className="text-xs text-brand underline">Datos y equipo</Link></span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel>
              <SectionTitle icon="user">Email</SectionTitle>
              <EmailChange email={access.email} provider={access.provider} hasPassword={access.hasPassword} status={emailStatus} />
            </Panel>
            <Panel>
              <SectionTitle icon="shield">Contraseña</SectionTitle>
              <PasswordChange hasPassword={access.hasPassword} />
            </Panel>
          </div>
          <Panel>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <SectionTitle icon="logout">Sesión</SectionTitle>
                <p className="help -mt-2">Cerrar sesión solo en este dispositivo o en todos.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <form action={signOut}>
                  <SubmitButton className="btn-secondary min-h-11" pendingText="Cerrando sesión…">Cerrar sesión</SubmitButton>
                </form>
                <SignOutEverywhere />
              </div>
            </div>
          </Panel>
          <details className="rounded-xl border border-danger/30 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-danger">Borrar mi cuenta</summary>
            <p className="help my-3">Borra tu cuenta y tus datos personales. Las campañas y los movimientos de tu organización se conservan el tiempo que exige la ley.</p>
            <DeleteArtistAccount hasPassword={access.hasPassword} alone={alone} />
          </details>
        </div>
      )}
      {/* En la web los textos legales no tienen otro enlace (en la app están en el menú de Cuenta). */}
      {!inApp && (
        <Panel className="mt-6">
          <SectionTitle icon="invoice">Legal</SectionTitle>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <li><Link href="/legal#terminos-artistas" className="text-brand underline">Términos para artistas</Link></li>
            <li><Link href="/legal#privacidad" className="text-brand underline">Política de privacidad</Link></li>
            <li><Link href="/legal" className="text-brand underline">Aviso legal</Link></li>
          </ul>
        </Panel>
      )}
    </>
  );
}
