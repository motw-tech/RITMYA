import { EVENTS_ENABLED } from "@/lib/events";
import { redirect } from "next/navigation";
import { CreatorShell, type PanelNavGroup, type PanelTab, type SideLink } from "@/components/app/creator/CreatorShell";
import { isAppRequest } from "@/lib/in-app";
import { Notice, statusText } from "@/components/app/creator/ui";
import { signOut } from "@/app/(auth)/actions";
import { stopViewAs } from "@/lib/view-as";
import { Suspense } from "react";
import { ReadOnlyNotice } from "@/components/app/ReadOnlyNotice";
import Link from "next/link";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getPanelContent, getTheme } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { creatorPendingCounts } from "@/lib/creator/todo";
import { unreadCreatorNotices } from "@/lib/creator-notices";
import { Icon } from "@/components/app/icons";

/** Título propio en cada página del panel: «Mi dinero · Ritmya» (#128). */
export const metadata = { title: { default: "Panel de creador · Ritmya", template: "%s · Ritmya" } };

/** Menú con los contadores de lo que le toca (#332): contraofertas en «Campañas»; cambios y publicaciones en «Mis vídeos». */
const groups = (todo: { campaigns: number; videos: number }, unread: number): PanelNavGroup[] => [
  {
    items: [
      { href: "/app/creador", label: "Inicio", icon: "home", exact: true },
      // Avisos (19/11/2026): lo mismo que le llega por email, dentro de la app.
      { href: "/app/creador/avisos", label: "Avisos", icon: "bell", badge: unread ? String(unread) : undefined },
    ],
  },
  {
    title: "Vídeos",
    items: [
      { href: "/app/creador/campanas", label: "Campañas", icon: "campaigns", badge: todo.campaigns ? String(todo.campaigns) : undefined },
      { href: "/app/creador/videos", label: "Mis vídeos", icon: "videos", badge: todo.videos ? String(todo.videos) : undefined },
      // Eventos y conciertos.
      ...(EVENTS_ENABLED ? [{ href: "/app/creador/eventos", label: "Eventos", icon: "ticket" as const }] : []),
      { href: "/app/creador/estadisticas", label: "Estadísticas", icon: "stats" },
    ],
  },
  {
    title: "Dinero",
    items: [
      { href: "/app/creador/dinero", label: "Mi dinero", icon: "money" },
      { href: "/app/creador/referidos", label: "Referidos", icon: "referrals" },
    ],
  },
  {
    title: "Cuenta y ayuda",
    items: [
      { href: "/app/creador/cuenta", label: "Mi cuenta", icon: "user" },
      { href: "/app/creador/cuentas-vinculadas", label: "Cuentas vinculadas", icon: "link" },
      { href: "/app/creador/ayuda", label: "Ayuda", icon: "help" },
    ],
  },
];

/**
 * Barra inferior de la app de iOS (solo allí): los apartados de cada día; el resto, en «Más». Desde el 19/11/2026,
 * «Avisos» en lugar de «Dinero» (que pasa a «Más»), como en el panel del artista.
 */
const APP_TABS: PanelTab[] = [
  { href: "/app/creador" },
  { href: "/app/creador/campanas" },
  { href: "/app/creador/videos", label: "Vídeos" },
  { href: "/app/creador/avisos" },
];

export default async function CreatorLayout({ children }: { children: React.ReactNode }) {
  const s = await requireRole("creator");
  const [bundle, theme, panel, todo, inApp, access, unread] = await Promise.all([getMyCreator(s.userId), getTheme(), getPanelContent(), creatorPendingCounts(s.userId), isAppRequest(), s.viewingAs ? null : getAccountAuth(s).catch(() => null), unreadCreatorNotices(s.userId)]);
  // Alta desde el admin con enlace de acceso: sin contraseña no puede entrar con email. Se le pide crearla.
  const needsPassword = !!access && access.provider === "email" && !access.hasPassword;
  if (!bundle || bundle.creator.review_status === "incomplete") redirect("/app/creador/onboarding");
  const { creator } = bundle;
  const sideLinks: SideLink[] = [];
  if (panel.community_url) sideLinks.push({ kicker: panel.community_kicker, label: panel.community_label, href: panel.community_url });
  if (panel.extra_url && panel.extra_label) sideLinks.push({ kicker: panel.extra_kicker, label: panel.extra_label, href: panel.extra_url });

  return (
    <CreatorShell
      groups={groups(todo, unread)}
      user={{ name: creator.display_name || s.profile.full_name || s.email.split("@")[0], email: s.email, avatar: creator.avatar_url, status: statusText[creator.review_status === "rejected" && creator.rejected_final ? "rejected_final" : creator.review_status] ?? creator.review_status }}
      logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      sideLinks={sideLinks}
      signOutAction={signOut}
      viewingAs={s.viewingAs ? { adminEmail: s.viewingAs.adminEmail, exitAction: stopViewAs } : undefined}
      tabs={inApp ? APP_TABS : undefined}
      autoTheme={inApp}
      // En la app los avisos están en la barra inferior: sin la campana repetida arriba.
      headerExtra={
        inApp ? undefined : (
          <Link href="/app/creador/avisos" className="relative inline-flex h-11 w-11 items-center justify-center rounded-full text-foreground/80 transition hover:bg-foreground/[0.07] hover:text-foreground" aria-label={unread ? `Avisos: ${unread} sin leer` : "Avisos"}>
            <Icon name="bell" size={18} />
            {unread > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 min-w-4 rounded-full bg-brand px-1 text-center text-[10px] font-bold leading-4 text-white">{unread > 9 ? "9+" : unread}</span>}
          </Link>
        )
      }
    >
      {needsPassword && (
        <Notice tone="info" title="Crea tu contraseña">
          Has entrado con un enlace de acceso. Para poder entrar también con tu email y una contraseña, créala en <Link href="/app/creador/cuenta" className="underline">Mi cuenta</Link>.
        </Notice>
      )}
      {children}
      {s.viewingAs && (
        <Suspense>
          <ReadOnlyNotice />
        </Suspense>
      )}
    </CreatorShell>
  );
}
