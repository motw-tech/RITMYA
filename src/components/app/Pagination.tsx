import Link from "next/link";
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
    <nav aria-label={label} className="flex flex-wrap items-center gap-2">
      {options.map(([v, l]) => (
        <Link
          key={v}
          href={hrefWith(base, params, { [name]: v, pagina: undefined })}
          aria-current={value === v ? "page" : undefined}
          className={`rounded-full px-3 py-1.5 text-sm ${value === v ? "bg-foreground text-white" : "border border-border hover:bg-foreground/5"}`}
        >
          {l}
        </Link>
      ))}
    </nav>
  );
}
