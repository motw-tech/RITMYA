/** Qué cambia entre dos versiones de un objeto (registro de actividad, #158). Sin "server-only": tiene tests. */
export type Changes = Record<string, { from: unknown; to: unknown }>;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Campos que cambian entre `before` y `after` (solo las claves de `after`, o las indicadas). */
export function changes(before: Record<string, unknown> | null | undefined, after: Record<string, unknown>, keys?: string[]): Changes {
  const out: Changes = {};
  for (const k of keys ?? Object.keys(after)) {
    const from = before?.[k];
    const to = after[k];
    if (!same(from, to)) out[k] = { from: from ?? null, to: to ?? null };
  }
  return out;
}

