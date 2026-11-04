/**
 * Lecturas sin tope silencioso (#auditoría I8, I9). PostgREST corta toda consulta o RPC de conjuntos a `max_rows`
 * (1000 en supabase/config.toml y por defecto en Supabase) sin avisar, y un `.in()` con cientos de UUID hace una URL
 * demasiado larga. Estos helpers no dependen de Supabase: reciben una función que lanza la consulta.
 */

/** Tamaño de página: igual que `max_rows` (si se baja allí, bájalo aquí). */
export const PAGE_SIZE = 1000;
/** Ids por lote en un `.in()` (mismo criterio que earningKinds en campaign-flow.ts). */
export const IN_CHUNK = 200;

type Res<T> = { data: T[] | null; error: { message: string } | null };

/**
 * Lee todas las filas paginando con `.range(from, to)`. La consulta tiene que tener un orden total (añade el id
 * como desempate) para que las páginas no se solapen ni se salten filas.
 */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<Res<T>>, pageSize = PAGE_SIZE): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}

/** Parte una lista de ids (sin vacíos ni repetidos) en lotes. */
export function chunk<T>(ids: (T | null | undefined)[], size = IN_CHUNK): T[][] {
  const unique = [...new Set(ids.filter((x): x is T => x != null && x !== ""))];
  const out: T[][] = [];
  for (let i = 0; i < unique.length; i += size) out.push(unique.slice(i, i + size));
  return out;
}

/** Lanza la consulta `.in()` por lotes de 200 ids (en paralelo) y junta las filas. Sin ids no consulta nada. */
export async function inChunks<T, K = string>(ids: (K | null | undefined)[], run: (ids: K[]) => PromiseLike<Res<T>>, size = IN_CHUNK): Promise<T[]> {
  const results = await Promise.all(chunk(ids, size).map((c) => run(c)));
  const out: T[] = [];
  for (const { data, error } of results) {
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}
