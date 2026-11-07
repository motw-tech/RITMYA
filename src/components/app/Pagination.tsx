import Link from "next/link";
import { redirect } from "next/navigation";
import { formatNumber } from "@/lib/pricing";

/**
 * Paginación de las listas del admin por `searchParams` (#188): «Mostrando X–Y de N» y Anterior/Siguiente.
 * `params` son los filtros actuales (se conservan al cambiar de página).
 */
export const PAGE_SIZE = 50;

/** Página (1…) leída de los searchParams y su rango para `.range(from, to)`. */
export function pageRange(raw: string | undefined, size = PAGE_SIZE): { page: number; from: number; to: number; size: number } {
  const n = Number.parseInt(raw ?? "1", 10);
  const page = Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 1;
  return { page, from: (page - 1) * size, to: page * size - 1, size };
}

/**
 * PostgREST responde 416 (PGRST103) si se pide un rango más allá de la última fila, y en el detalle dice cuántas hay
 * («…but there are only 3 rows»). Devuelve ese total; null si el error es otro (o no hay error).
 */
export function totalFromRangeError(error: { code?: string; details?: string | null } | null | undefined): number | null {
  if (error?.code !== "PGRST103") return null;
  const m = /only (\d+)/.exec(error.details ?? "");
  return m ? Number(m[1]) : 0;
}

/**
 * Página más allá de la última (un enlace viejo, filas borradas, «?pagina=99»): redirige a la última página con
 * datos en lugar de enseñar un error (416) o una lista vacía engañosa. Llámalo antes de `mustCount`.
 */
export function redirectPastEnd(
  res: { data: unknown[] | null; error: { code?: string; details?: string | null } | null; count: number | null },
  { page, size = PAGE_SIZE, base, params }: { page: number; size?: number; base: string; params: Record<string, string | undefined> },
): void {
  if (page <= 1) return;
  const total = totalFromRangeError(res.error) ?? (!res.error && !res.data?.length ? res.count : null);
  if (total == null) return;
  const last = Math.max(1, Math.ceil(total / size));
  if (page > last) redirect(hrefWith(base, params, { pagina: last > 1 ? String(last) : undefined }));
}

export function hrefWith(base: string, params: Record<string, string | undefined>, patch: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...params, ...patch })) if (v != null && v !== "") q.set(k, v);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

export function Pagination({ base, params, page, size = PAGE_SIZE, total, shown, label = "resultados" }: { base: string; params: Record<string, string | undefined>; page: number; size?: number; total: number; shown: number; label?: string }) {
  if (!total) return null;
  const first = (page - 1) * size + 1;
  const last = (page - 1) * size + shown;
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <nav aria-label="Paginación" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
      <p>
        Mostrando {formatNumber(first)}–{formatNumber(last)} de {formatNumber(total)} {label}
      </p>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          {page > 1 ? <Link className="btn-ghost px-3 text-xs" href={hrefWith(base, params, { pagina: String(page - 1) })} rel="prev">← Anterior</Link> : <span className="px-3 opacity-50">← Anterior</span>}
          <span aria-current="page">Página {page} de {pages}</span>
          {page < pages ? <Link className="btn-ghost px-3 text-xs" href={hrefWith(base, params, { pagina: String(page + 1) })} rel="next">Siguiente →</Link> : <span className="px-3 opacity-50">Siguiente →</span>}
        </div>
      )}
    </nav>
  );
}

/** Filtros con forma de «pastilla»: el activo expone aria-current (#187). */
export function FilterPills({ base, params, name, value, options, label }: { base: string; params: Record<string, string | undefined>; name: string; value: string; options: [string, string][]; label: string }) {
  return (
    <nav aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {options.map(([v, l]) => (
        <Link
          key={v}
          href={hrefWith(base, params, { [name]: v, pagina: undefined })}
          aria-current={value === v ? "page" : undefined}
          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${value === v ? "border-foreground bg-foreground text-white" : "border-border bg-surface text-muted hover:text-foreground"}`}
        >
          {l}
        </Link>
      ))}
    </nav>
  );
}
