import "server-only";
import { getNav } from "@/lib/config";

/** Cuántos enlaces del menú (header y footer) llevan a esta ancla de la home o página. */
export async function navLinksTo(target: string): Promise<number> {
  const nav = await getNav("editor");
  const norm = (h: string) => h.replace(/^\/?#/, "#");
  const t = norm(target);
  return [...nav.header, ...nav.footer].filter((l) => norm(l.href) === t || l.href.replace(/[?#].*$/, "") === target).length;
}
