import Link from "next/link";
import { PaperShell, type PaperNavGroup } from "@/components/app/creator/PaperShell";
import { AppShell } from "@/components/app/creator/AppShell";
import { isAppRequest } from "@/lib/in-app";
import { stopViewAs } from "@/lib/view-as";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import { Icon } from "@/components/app/icons";
import { Notice } from "@/components/app/creator/ui";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getPanelContent, getTheme } from "@/lib/config";
import { activeMembership, getMyOrg, orgPendingCounts, pendingInvitations } from "@/lib/orgs";
import { MEMBER_ROLE_LABEL } from "@/lib/org-types";
import { activeProvider } from "@/lib/payments";
import { orgEventPendingCount } from "@/lib/event-flow";
import { EVENTS_ENABLED } from "@/lib/events";
import { PanelProvider } from "./PanelContext";
import { OrgSwitcher } from "./OrgSwitcher";
import { PendingInvites } from "./PendingInvites";
import { orgBillingStatus } from "@/lib/campaign-publish-rules";
import { formatDateEs } from "@/lib/dates";
import { AppUpdateNotice } from "@/components/app/AppUpdateNotice";
import { reportError } from "@/lib/db";

export default async function ArtistLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("artist");
  // Los contadores del menú salen con el id de la organización activa (membresías + cookie, la misma elección que
  // getMyOrg), a la vez que se leen la organización y su equipo; sin organización no se enseñan.
  // Con la membresía ya leída (sin volver a pedirla) y la facturación a la vez que lo demás: antes eran 5 viajes a la
  // base de datos seguidos antes de pintar nada, ahora 3 (revisión de la app, 11/12/2026).
  // En la app, el punto de «Mis campañas» llega después por streaming: la barra se pinta sin esperar a los contadores.
  const memberP = activeMembership(s.userId);
  const countsP = memberP.then((m) => (m ? Promise.all([orgPendingCounts(m.org_id, s.userId, m), EVENTS_ENABLED ? orgEventPendingCount(m.org_id) : 0] as const) : null));
  // PERF-04: si falla la consulta, se registra y se avisa (antes desaparecía el aviso, como si los datos estuvieran completos).
  const billingP = memberP.then((m) => (m ? orgBillingStatus(m.org_id).catch((e) => (reportError("panel artista: facturación", e, { org: m.org_id }), "error" as const)) : null));
  const [bundle, theme, panel, invites, billingAll, inApp, access] = await Promise.all([getMyOrg(s), getTheme(), getPanelContent(), pendingInvitations(s.userId), billingP, isAppRequest(), s.viewingAs ? null : getAccountAuth(s).catch(() => null)]);
  // Alta desde el admin o invitación al equipo (13/11/2026): entra con el enlace y luego no puede entrar con contraseña
  // porque no tiene. Se le pide crearla.
  const needsPassword = !!access && access.provider === "email" && !access.hasPassword;
  // Pregunta 4 de Codex (21/12/2026): 7 días desde el alta para completar los datos fiscales; hasta entonces se publica
  // sin ellos y, pasado el plazo, ni se crean ni se publican campañas.
  const billingError = !!bundle && billingAll === "error";
  const billing = bundle && billingAll !== "error" ? billingAll : null;
  const notices = (
    <>
      {needsPassword && (
        <Notice tone="info" title="Crea tu contraseña">
          Has entrado con un enlace de acceso. Para poder entrar también con tu email y una contraseña, créala en <Link href="/app/artista/cuenta" className="underline">Cuenta</Link>.
        </Notice>
      )}
      {invites.length > 0 && <PendingInvites invites={invites} readOnly={!!s.viewingAs} />}
      {/* UI-01/A11Y-01 (17/12/2026): el responsable tiene el botón (44 px); a un miembro se le dice quién puede hacerlo. */}
      {billingError && (
        <Notice tone="warn" title="No hemos podido comprobar vuestros datos fiscales">
          Recarga la página en un momento. Si sigue igual, revisa que estén completos en <Link href="/app/artista/organizacion" className="underline">Organización</Link>.
        </Notice>
      )}
      {billing && !billing.fiscal && bundle && (
        <Notice
          tone={billing.fiscal_overdue ? "danger" : "warn"}
          title={billing.fiscal_overdue ? "Faltan vuestros datos fiscales" : "Completa vuestros datos fiscales"}
          action={bundle.membership.role === "owner" ? <Link href="/app/artista/organizacion" className="btn-secondary min-h-11 shrink-0">Completarlos ahora</Link> : undefined}
        >
          {billing.fiscal_overdue
            ? "Ha pasado el plazo: hasta que los completéis no podréis crear ni publicar campañas."
            : `Completad la razón social, el NIF y la dirección antes del ${billing.fiscal_due_at ? formatDateEs(billing.fiscal_due_at) : "final de esta semana"}: hasta entonces podéis publicar campañas, después ya no sin ellos.`}
          {bundle.membership.role !== "owner" && " Los rellena el responsable de la organización: pídeselo."}
        </Notice>
      )}
      {bundle && bundle.org.review_status !== "approved" && (
        <Notice tone={bundle.org.review_status === "rejected" ? "danger" : "info"} title={bundle.org.review_status === "rejected" ? "No hemos podido aceptar tu cuenta" : "Estamos revisando tu cuenta"}>
          {bundle.org.review_status === "rejected"
            ? <>Te hemos explicado el motivo en <Link href="/app/artista/avisos" className="underline">Avisos</Link>. Si crees que es un error, escríbenos desde Ayuda.</>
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
        pendingDot={countsP.then((c) => !!bundle && !!c && c[0].todo > 0).catch(() => false)}
        viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, userName: s.profile.full_name || s.email, exitAction: stopViewAs } : undefined}
      >
        {notices}
        <Suspense>
          <AppUpdateNotice />
        </Suspense>
        <PanelProvider readOnly={!!s.viewingAs}>{children}</PanelProvider>
        {s.viewingAs && (
          <Suspense>
            <ReadOnlyNotice />
          </Suspense>
        )}
      </AppShell>
    );
  }

  // Web (rediseño del 26/11/2026, «web artista.pdf»): «+ Crear campaña», Mis campañas y Saldo y facturas; «Tu sello» con
  // Cuenta, Equipo, Invita y gana y Ayuda. Avisos es la campana de arriba; Macroinfluencers se abre desde Crear campaña;
  // Eventos, si están activados, sigue en el menú. Inicio lleva a Mis campañas.
  const orgCounts = await countsP;
  const [counts, eventsTodo] = bundle && orgCounts ? orgCounts : [{ todo: 0, unread: 0 }, 0];
  const nav: PaperNavGroup[] = [
    {
      items: [
        { href: "/app/artista/campanas", label: "Mis campañas", icon: "list", badge: counts.todo ? String(counts.todo) : undefined },
        { href: "/app/artista/dinero", label: "Saldo y facturas", icon: "wallet" },
        ...(EVENTS_ENABLED ? [{ href: "/app/artista/eventos", label: "Eventos", icon: "ticket" as const, badge: eventsTodo ? String(eventsTodo) : undefined }] : []),
      ],
    },
    {
      title: "Tu sello",
      items: [
        { href: "/app/artista/cuenta", label: "Cuenta", icon: "user" },
        { href: "/app/artista/organizacion", label: "Equipo", icon: "referrals" },
        { href: "/app/artista/referidos", label: "Invita y gana", icon: "gift" },
        { href: "/app/artista/ayuda", label: "Ayuda", icon: "help" },
        ...(panel.support_whatsapp ? [{ href: `https://wa.me/${panel.support_whatsapp.replace(/\D/g, "")}`, label: "WhatsApp con Ritmya", icon: "whatsapp" as const, external: true }] : []),
      ],
    },
  ];
  const person = s.profile.full_name || s.email.split("@")[0];
  return (
    <PaperShell
      groups={nav}
      user={bundle ? { name: bundle.org.name, sub: `${person} · ${MEMBER_ROLE_LABEL[bundle.membership.role]}` } : { name: person, sub: "Sin organización" }}
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      // Sin organización, el inicio es la página que explica cómo vincular la cuenta.
      homeHref={bundle ? "/app/artista/campanas" : "/app/artista"}
      primaryAction={{ href: "/app/artista/campanas/nueva", label: "Crear campaña", icon: "plus" }}
      viewingAs={s.viewingAs ? { exitAction: stopViewAs, name: person } : undefined}
      sidebarExtra={bundle && bundle.orgs.length > 1 ? <OrgSwitcher orgs={bundle.orgs} current={bundle.org.id} readOnly={!!s.viewingAs} /> : undefined}
      headerExtra={
        <Link href="/app/artista/avisos" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:border-foreground/25" aria-label={counts.unread ? `Avisos: ${counts.unread} sin leer` : "Avisos"}>
          <Icon name="bell" size={18} />
          {counts.unread > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-on-brand">{counts.unread > 9 ? "9+" : counts.unread}</span>}
        </Link>
      }
    >
      {/* UI-1: también el aviso fiscal (antes, una organización aceptada y activa no lo veía nunca en la web). */}
      {(needsPassword || invites.length > 0 || billingError || (billing && !billing.fiscal) || (bundle && (bundle.org.review_status !== "approved" || bundle.org.status !== "active"))) && <div className="vz-shell-notices space-y-3">{notices}</div>}
      <PanelProvider readOnly={!!s.viewingAs}>{children}</PanelProvider>
      {s.viewingAs && (
        <Suspense>
          <ReadOnlyNotice />
        </Suspense>
      )}
    </PaperShell>
  );
}
