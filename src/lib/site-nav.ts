import type { CaseItem, FaqContent, NavContent, NavLink, ShowcaseContent, StepsContent, StoriesContent } from "@/lib/site-content";
import { CORE_PAGES } from "@/lib/site-content";

/** Anclas de la home y páginas que solo existen si su sección tiene contenido (ver los componentes de cada sección). */
export function unavailableTargets(c: { showcase: ShowcaseContent; steps: StepsContent; stories: StoriesContent; faq: FaqContent; cases: CaseItem[] }): Set<string> {
  const off = new Set<string>();
  // El escaparate (#creadores) ya no se monta en la home (ver admin/web/presentacion): su ancla nunca existe. La página
  // /creadores es otra cosa y no se toca.
  off.add("creadores");
  if (!c.steps.enabled || c.steps.steps.length === 0) off.add("como-funciona");
  if (!c.stories.enabled || c.stories.cards.length === 0) off.add("historias");
  if (!c.faq.enabled || c.faq.items.length === 0) off.add("faq");
  if (c.cases.length === 0) off.add("/casos");
  return off;
}

/** ¿Este enlace lleva a algo que ahora no existe? ("/#historias" con Historias oculta, "/casos" sin casos…) */
export function isUnavailable(href: string, off: Set<string>): boolean {
  const anchor = href.match(/^\/?#([\w-]+)$/)?.[1];
  if (anchor) return off.has(anchor);
  return off.has(href.replace(/[?#].*$/, ""));
}

/** Menú sin enlaces rotos. */
export function filterNav(nav: NavContent, off: Set<string>): NavContent {
  const keep = (l: NavLink) => !isUnavailable(l.href, off);
  return { ...nav, header: nav.header.filter(keep), footer: nav.footer.filter(keep) };
}

/** Páginas principales que el menú no enlaza: se muestran en una columna fija del footer (a un clic desde la home). */
export function missingCorePages(nav: NavContent): NavLink[] {
  const linked = new Set([...nav.header, ...nav.footer].map((l) => l.href.replace(/[?#].*$/, "")));
  return CORE_PAGES.filter((p) => !linked.has(p.href));
}
