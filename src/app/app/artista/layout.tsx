import Link from "next/link";
import { CreatorShell, type PanelNavGroup } from "@/components/app/creator/CreatorShell";
import { AppShell } from "@/components/app/creator/AppShell";
import { isAppRequest } from "@/lib/in-app";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import { Icon } from "@/components/app/icons";
import { Notice } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getPanelContent, getTheme } from "@/lib/config";
import { activeOrgId, getMyOrg, orgPendingCounts, pendingInvitations } from "@/lib/orgs";
import { MEMBER_ROLE_LABEL, orgTypeLabel } from "@/lib/org-types";
import { activeProvider } from "@/lib/payments";
import { orgEventPendingCount } from "@/lib/event-flow";
import { EVENTS_ENABLED } from "@/lib/events";
import { PanelProvider } from "./PanelContext";
import { OrgSwitcher } from "./OrgSwitcher";
import { PendingInvites } from "./PendingInvites";

export default async function ArtistLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("artist");
  // Los contadores del menú salen con el id de la organización activa (membresías + cookie, la misma elección que
  // getMyOrg), a la vez que se leen la organización y su equipo; sin organización no se enseñan.
  const countsP = activeOrgId(s.userId).then((orgId) => (orgId ? Promise.all([orgPendingCounts(orgId, s.userId), EVENTS_ENABLED ? orgEventPendingCount(orgId) : 0]) : null));
  const [bundle, theme, panel, invites, orgCounts, inApp, access] = await Promise.all([getMyOrg(s), getTheme(), getPanelContent(), pendingInvitations(s.userId), countsP, isAppRequest(), s.viewingAs ? null : getAccountAuth(s).catch(() => null)]);
  // Alta desde el admin o invitación al equipo (13/11/2026): entra con el enlace y luego no puede entrar con contraseña
  // porque no tiene. Se le pide crearla.
  const needsPassword = !!access && access.provider === "email" && !access.hasPassword;
  const [counts, eventsTodo] = bundle && orgCounts ? orgCounts : [{ todo: 0, unread: 0 }, 0];
  const groups: PanelNavGroup[] = [
    { items: [{ href: "/app/artista", label: "Inicio", icon: "home", exact: true }] },
    {
      title: "Campañas",
      items: [
        // Total pendiente de decidir en el menú (#152).
        { href: "/app/artista/campanas", label: "Mis campañas", icon: "campaigns", badge: counts.todo ? String(counts.todo) : undefined },
        // Macroinfluencers (16/11/2026): creadores grandes con precio fijo, justo debajo de sus campañas.
        { href: "/app/artista/macroinfluencers", label: "Macroinfluencers", icon: "sparkles" },
        // Eventos y conciertos: solicitudes por responder en el menú.
        ...(EVENTS_ENABLED ? [{ href: "/app/artista/eventos", label: "Eventos", icon: "ticket" as const, badge: eventsTodo ? String(eventsTodo) : undefined }] : []),
        { href: "/app/artista/dinero", label: "Saldo y facturas", icon: "money" },
        { href: "/app/artista/referidos", label: "Invita y gana", icon: "referrals" },
      ],
    },
    {
      title: "Organización",
      items: [
        { href: "/app/artista/avisos", label: "Avisos", icon: "bell", badge: counts.unread ? String(counts.unread) : undefined },
        { href: "/app/artista/organizacion", label: "Datos y equipo", icon: "referrals" },
        { href: "/app/artista/ayuda", label: "Ayuda", icon: "help" },
        { href: "/app/artista/cuenta", label: "Mi cuenta", icon: "user" },
      ],
    },
  ];
  const notices = (
    <>
      {needsPassword && (
        <Notice tone="info" title="Crea tu contraseña">
          Has entrado con un enlace de acceso. Para poder entrar también con tu email y una contraseña, créala en <Link href="/app/artista/cuenta" className="underline">Mi cuenta</Link>.
        </Notice>
      )}
      {invites.length > 0 && <PendingInvites invites={invites} readOnly={!!s.viewingAs} />}
      {bundle && bundle.org.review_status !== "approved" && (
        <Notice tone={bundle.org.review_status === "rejected" ? "danger" : "info"} title={bundle.org.review_status === "rejected" ? "No hemos podido aceptar tu cuenta" : "Estamos revisando tu cuenta"}>
          {bundle.org.review_status === "rejected"
            ? "Escríbenos desde Ayuda si crees que es un error."
            : "Puedes entrar y verlo todo, pero no podrás enviar campañas hasta que Ritmya acepte la cuenta. Te avisamos por email."}
        </Notice>
      )}
      {bundle && bundle.org.status !== "active" && (
        <Notice tone="warn" title={`${bundle.org.name} está en pausa`}>
          Mientras esté en pausa no se pueden crear ni decidir campañas, vídeos ni publicaciones. Sí puedes consultarlo todo, cambiar los datos de la organización y el equipo, y leer los avisos.{" "}
          {/* «Añadir saldo» solo existe con pasarela (TopUpSection); sin ella, el ingreso se hace por transferencia. */}
          {activeProvider() && !inApp ? (
            <>Si es por falta de saldo, puedes <Link href={`/app/artista/dinero?org=${bundle.org.id}`} className="underline">añadir saldo</Link>; si no, escríbenos.</>
          ) : (
            <>Si es por falta de saldo, escríbenos{panel.support_email ? <> a <a href={`mailto:${panel.support_email}`} className="underline">{panel.support_email}</a></> : null} y te indicamos cómo hacer el ingreso por transferencia; si es por otro motivo, escríbenos también.</>
          )}
        </Notice>
      )}
    </>
  );

  // App de iOS (especificación del 20/11/2026): abajo Mis campañas, Crear («+», centro) y Cuenta; arriba solo el logo o
  // volver (el artista no tiene saldo ni «+» arriba). Sin pestaña de Avisos: lo pendiente, con punto en Mis campañas.
  if (inApp) {
    return (
      <AppShell
        role="artista"
        logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
        pendingDot={counts.todo > 0}
        viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, userName: s.profile.full_name || s.email, exitAction: stopViewAs } : undefined}
      >
        {notices}
        <PanelProvider readOnly={!!s.viewingAs}>{children}</PanelProvider>
        {s.viewingAs && (
          <Suspense>
            <ReadOnlyNotice />
          </Suspense>
        )}
      </AppShell>
    );
  }

  const sideLinks = panel.support_whatsapp ? [{ kicker: "Soporte", label: "WhatsApp con Ritmya", href: `https://wa.me/${panel.support_whatsapp.replace(/\D/g, "")}` }] : [];
  return (
    <CreatorShell
      termsHref="/legal#terminos-artistas"
      groups={groups}
      user={{ name: s.profile.full_name || s.email.split("@")[0], email: s.email, avatar: null, status: bundle ? `${orgTypeLabel(bundle.org.type)} · ${bundle.org.name}` : "Sin organización" }}
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      sideLinks={sideLinks}
      signOutAction={signOut}
      viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, exitAction: stopViewAs } : undefined}
      kicker="Panel de artista"
      roleLabel={bundle ? MEMBER_ROLE_LABEL[bundle.membership.role] : "Equipo"}
      helpHref="/app/artista/ayuda"
      accountHref="/app/artista/cuenta"
      homeHref="/app/artista"
      sidebarExtra={bundle && bundle.orgs.length > 1 ? <OrgSwitcher orgs={bundle.orgs} current={bundle.org.id} readOnly={!!s.viewingAs} /> : undefined}
      headerExtra={
        <Link href="/app/artista/avisos" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground/80 transition hover:bg-foreground/[0.07] hover:text-foreground" aria-label={counts.unread ? `Avisos: ${counts.unread} sin leer` : "Avisos"}>
          <Icon name="bell" size={18} />
          {counts.unread > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-on-brand">{counts.unread > 9 ? "9+" : counts.unread}</span>}
        </Link>
      }
    >
      {notices}
      <PanelProvider readOnly={!!s.viewingAs}>{children}</PanelProvider>
      {s.viewingAs && (
        <Suspense>
          <ReadOnlyNotice />
        </Suspense>
      )}
    </CreatorShell>
  );
}
