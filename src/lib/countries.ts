/**
 * Países (ISO 3166-1 alfa-2) con sus nombres en español, sacados de Intl (sin listas a mano), y lectura del campo
 * «Países» de las estadísticas: «ES 62, MX 12», «ES:62», «España 62»… Lo que no se entiende se devuelve como
 * error con el trozo concreto, nunca se descarta en silencio (#164).
 */

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

let cache: { names: Map<string, string>; byName: Map<string, string> } | null = null;

function table() {
  if (cache) return cache;
  const names = new Map<string, string>();
  const byName = new Map<string, string>();
  let dn: Intl.DisplayNames | null = null;
  try {
    dn = new Intl.DisplayNames(["es"], { type: "region", fallback: "none" });
  } catch {
    dn = null;
  }
  for (const a of LETTERS)
    for (const b of LETTERS) {
      const code = a + b;
      const name = dn?.of(code);
      // Sin ICU completo, Intl devuelve el propio código: entonces no se puede validar por nombre.
      if (name && name !== code) {
        names.set(code, name);
        byName.set(norm(name), code);
      }
    }
  // Nombres habituales que Intl escribe de otra forma.
  for (const [alias, code] of [["eeuu", "US"], ["usa", "US"], ["estados unidos", "US"], ["reino unido", "GB"], ["uk", "GB"], ["republica dominicana", "DO"], ["rep dominicana", "DO"]] as const) byName.set(alias, code);
  cache = { names, byName };
  return cache;
}

/** Nombre en español de un código de país («ES» → «España»). */
export function countryName(code: string): string {
  return table().names.get(code.toUpperCase()) ?? code;
}

export function isCountryCode(code: string): boolean {
  const t = table();
  return t.names.size === 0 ? /^[A-Z]{2}$/.test(code) : t.names.has(code);
}

/** Lee «ES 62, MX 12» (o «España 62», «ES:62», «ES 62 %»). Devuelve los países o la lista de trozos que no entiende. */
export function parseCountryShares(text: string): { ok: true; shares: Record<string, number> } | { ok: false; errors: string[] } {
  const shares: Record<string, number> = {};
  const errors: string[] = [];
  const parts = text
    .split(/[,;\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const m = /^(.+?)[\s:=]+(\d+(?:[.,]\d+)?)\s*%?$/.exec(part);
    if (!m) {
      errors.push(`«${part}»: escribe el código o el nombre del país y el porcentaje (p. ej. «ES 62»).`);
      continue;
    }
    const rawName = m[1].trim();
    const pct = Number(m[2].replace(",", "."));
    const upper = rawName.toUpperCase();
    const code = /^[A-Z]{2}$/.test(upper) && isCountryCode(upper) ? upper : table().byName.get(norm(rawName));
    if (!code) {
      errors.push(`«${rawName}» no es un país reconocido (usa el código de 2 letras, p. ej. ES, MX, AR).`);
      continue;
    }
    if (!(pct >= 0 && pct <= 100)) {
      errors.push(`«${part}»: el porcentaje tiene que estar entre 0 y 100.`);
      continue;
    }
    if (shares[code] != null) {
      errors.push(`${code} aparece dos veces.`);
      continue;
    }
    shares[code] = pct;
  }
  return errors.length ? { ok: false, errors } : { ok: true, shares };
}
