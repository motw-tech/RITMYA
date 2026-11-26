import { redirect } from "next/navigation";
import { Banner, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyOrg, pendingInvitations } from "@/lib/orgs";

/**
 * Sin Inicio, en la app (especificación del 20/11/2026) y en la web (rediseño del 26/11/2026): se abre en Mis
 * campañas, donde está lo pendiente. Sin organización se queda aquí, que explica cómo vincular la cuenta.
 */
export default async function ArtistHome() {
  const s = await requireRole("artist");
  const [bundle, panel] = await Promise.all([getMyOrg(s), getPanelContent()]);
  if (bundle) redirect("/app/artista/campanas");
  const first = (s.profile.full_name ?? "").trim().split(" ")[0];
  // Sin nombre, el saludo no deja una coma colgando (#253).
  const hello = first ? `Hola, ${first}` : "Hola";
  {
    // Con una invitación pendiente, el layout ya la enseña arriba: basta con aceptarla.
    const invites = await pendingInvitations(s.userId);
    return (
      <>
        <Banner icon="home" title={hello} subtitle="Tu cuenta todavía no está asignada a ningún artista, sello o distribuidora." />
        {invites.length ? (
          <Notice tone="info" title="Tienes una invitación pendiente">Acepta la invitación de arriba y tendrás acceso al panel de {invites.length === 1 ? invites[0].orgName : "tu organización"}.</Notice>
        ) : (
          <Notice tone="warn" title="Falta vincular tu cuenta">
            {panel.support_email ? <>Escríbenos a <a href={`mailto:${panel.support_email}`} className="underline">{panel.support_email}</a></> : "Escríbenos"} y te añadimos al equipo de tu organización en un momento.
          </Notice>
        )}
      </>
    );
  }
}
