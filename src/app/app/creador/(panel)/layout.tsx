import { EVENTS_ENABLED } from "@/lib/events";
import { redirect } from "next/navigation";
import { PaperShell, type PaperNavGroup } from "@/components/app/creator/PaperShell";
import { isAppRequest } from "@/lib/in-app";
import { Notice, statusText } from "@/components/app/creator/ui";
import { stopViewAs } from "@/lib/view-as";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import Link from "next/link";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getPanelContent, getTheme } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { creatorPendingCounts } from "@/lib/creator/todo";
import { unreadCreatorNotices } from "@/lib/creator-notices";
import { Icon } from "@/components/app/icons";
import { AppShell, type AppMenuItem } from "@/components/app/creator/AppShell";
import { getMoneySummary } from "@/lib/money";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { AppUpdateNotice } from "@/components/app/AppUpdateNotice";

/** Título propio en cada página del panel: «Mi cartera · Ritmya» (#128). */
export const metadata = { title: { default: "Panel de creador · Ritmya", template: "%s · Ritmya" } };

/**
 * Menú de la web (rediseño del 26/11/2026, «web creador.pdf»): Campañas, Mis campañas y Mi cartera; «Tu perfil» con
 * Cuenta, Estadísticas, Invita y gana y Ayuda. Lo pendiente (contraofertas, vídeos que publicar o cambiar) es un punto
 * en Mis campañas, como en la app. Inicio lleva a Campañas; Avisos es la campana de arriba; Mis vídeos, Premios y
 * Ranking se abren desde Mis campañas y la ficha; Cuentas vinculadas, desde Cuenta.
 */
const groups = (todo: { campaigns: number; videos: number }, community: { url: string; label: string } | null): PaperNavGroup[] => [
  {
    items: [
      { href: "/app/creador/campanas", label: "Campañas", icon: "music", also: ["/app/creador/premios", "/app/creador/ranking"] },
      { href: "/app/creador/mis-campanas", label: "Mis campañas", icon: "list", badge: todo.campaigns + todo.videos ? String(todo.campaigns + todo.videos) : undefined, also: ["/app/creador/videos"] },
      { href: "/app/creador/dinero", label: "Mi cartera", icon: "wallet", also: ["/app/creador/factura"] },
      // Eventos y conciertos, solo si están activados.
      ...(EVENTS_ENABLED ? [{ href: "/app/creador/eventos", label: "Eventos", icon: "ticket" as const }] : []),
    ],
  },
  {
    title: "Tu perfil",
    items: [
      { href: "/app/creador/cuenta", label: "Cuenta", icon: "user", also: ["/app/creador/cuentas-vinculadas"] },
      { href: "/app/creador/estadisticas", label: "Estadísticas", icon: "stats" },
      { href: "/app/creador/referidos", label: "Invita y gana", icon: "gift" },
      { href: "/app/creador/ayuda", label: "Ayuda", icon: "help" },
      ...(community ? [{ href: community.url, label: community.label, icon: "whatsapp" as const, external: true }] : []),
    ],
  },
];

/** Cartera para la pastilla de la cabecera de la app. Si falla, null: enseña «—» en vez de 0 €. */
async function walletFor(userId: string): Promise<number | null> {
  try {
    return (await getMoneySummary(userId)).available_cents;
  } catch (e) {
    reportError("walletFor", e, { userId });
    return null;
  }
}

export default async function CreatorLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("creator");
  // En la app, la barra de abajo y la cabecera se pintan sin esperar a la cartera ni a lo pendiente (revisión de la app,
  // 11/12/2026): llegan después por streaming. Si lo pendiente falla, sin punto (antes rompía todo el panel).
  const walletP = walletFor(s.userId);
  // Avisos sin leer: en la web, la campana; en la app, la fila «Avisos» de la hoja «Más» (UI-4, auditoría del
  // 17/12/2026: antes en la app solo se llegaba a Avisos desde una notificación push). Se piden ya, a la vez que lo demás.
  const inAppP = isAppRequest();
  const unreadP = unreadCreatorNotices(s.userId);
  const todoP = creatorPendingCounts(s.userId).catch((e) => {
    reportError("creatorPendingCounts", e, { userId: s.userId });
    return { campaigns: 0, videos: 0 };
  });
  const [bundle, theme, panel, inApp, access] = await Promise.all([getMyCreator(s.userId), getTheme(), getPanelContent(), inAppP, s.viewingAs ? null : getAccountAuth(s).catch(() => null)]);
  // Alta desde el admin con enlace de acceso: sin contraseña no puede entrar con email. Se le pide crearla.
  const needsPassword = !!access && access.provider === "email" && !access.hasPassword;
  if (!bundle || bundle.creator.review_status === "incomplete") redirect("/app/creador/onboarding");
  // Sin fecha de nacimiento (cuentas antiguas o dadas de alta por el admin) se pide al entrar (C3 de la auditoría de Joan).
  if (!s.viewingAs && !bundle.creator.birth_date) redirect("/app/creador/fecha-nacimiento");
  const { creator } = bundle;
  const notices = (
    <>
      {needsPassword && (
        <Notice tone="info" title="Crea tu contraseña">
          Has entrado con un enlace de acceso. Para poder entrar también con tu email y una contraseña, créala en <Link href="/app/creador/cuenta" className="underline">Cuenta</Link>.
        </Notice>
      )}
    </>
  );

  // App de iOS (especificación del 20/11/2026): cartera y «+» arriba; abajo Mis campañas, Campañas y Cuenta. Sin
  // pestaña de Avisos: lo pendiente está en Mis campañas (punto naranja) y llega por push; el historial, en «Más».
  if (inApp) {
    const unread = await unreadP;
    const menu: AppMenuItem[] = [
      { href: "/app/creador/avisos", label: unread ? `Avisos (${unread > 9 ? "9+" : unread} sin leer)` : "Avisos", badge: unread ? String(unread) : undefined },
      { href: "/app/creador/estadisticas", label: "Estadísticas" },
      { href: "/app/creador/referidos", label: "Invita y gana" },
      { href: "/app/creador/cuentas-vinculadas", label: "Cuenta de TikTok" },
      ...(EVENTS_ENABLED ? [{ href: "/app/creador/eventos", label: "Eventos" }] : []),
      ...(panel.community_url ? [{ href: panel.community_url, label: panel.community_label }] : []),
      { href: "/app/creador/ayuda", label: "Ayuda" },
    ];
    return (
      <AppShell
        role="creador"
        logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
        balance={walletP.then((w) => (w === null ? "—" : formatMoney(w)))}
        menu={menu}
        pendingDot={todoP.then((t) => t.campaigns + t.videos > 0)}
        viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, userName: creator.display_name || s.email, exitAction: stopViewAs } : undefined}
      >
        {notices}
        <Suspense>
          <AppUpdateNotice />
        </Suspense>
        {children}
        {s.viewingAs && (
          <Suspense>
            <ReadOnlyNotice />
          </Suspense>
        )}
      </AppShell>
    );
  }

  const [todo, unread, wallet] = await Promise.all([todoP, unreadP, walletP]);
  // Enlaces de la comunidad (WhatsApp…) del Panel de creador, al final del menú.
  const community = panel.community_url ? { url: panel.community_url, label: panel.community_label } : null;
  const navGroups = groups(todo, community);
  if (panel.extra_url && panel.extra_label) navGroups[navGroups.length - 1].items.push({ href: panel.extra_url, label: panel.extra_label, icon: "external", external: true });
  const handle = primaryAccount(bundle.accounts)?.handle;
  // Estado de la revisión del perfil («Aprobado», «En revisión»…), también junto al @usuario.
  const reviewText = statusText[creator.review_status === "rejected" && creator.rejected_final ? "rejected_final" : creator.review_status] ?? null;

  return (
    <PaperShell
      groups={navGroups}
      user={{ name: creator.display_name || s.profile.full_name || s.email.split("@")[0], sub: handle ? [`@${handle.replace(/^@/, "")}`, reviewText].filter(Boolean).join(" · ") : reviewText, avatar: creator.avatar_url }}
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      homeHref="/app/creador/campanas"
      wallet={{ text: wallet === null ? "—" : formatMoney(wallet), href: "/app/creador/dinero", label: "Mi cartera" }}
      viewingAs={s.viewingAs ? { exitAction: stopViewAs } : undefined}
      headerExtra={
        <Link href="/app/creador/avisos" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:border-foreground/25" aria-label={unread ? `Avisos: ${unread} sin leer` : "Avisos"}>
          <Icon name="bell" size={18} />
          {unread > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-on-brand">{unread > 9 ? "9+" : unread}</span>}
        </Link>
      }
    >
      {needsPassword && <div className="vz-shell-notices">{notices}</div>}
      {children}
      {s.viewingAs && (
        <Suspense>
          <ReadOnlyNotice />
        </Suspense>
      )}
    </PaperShell>
  );
}
