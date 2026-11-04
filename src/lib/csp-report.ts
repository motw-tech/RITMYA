/**
 * Lectura de los informes de la CSP (#336), sin dependencias de servidor. Los navegadores mandan dos formatos:
 *  · report-uri → { "csp-report": { "violated-directive", "effective-directive", "blocked-uri", "document-uri", "script-sample" } }
 *  · report-to  → [{ "type": "csp-violation", "body": { "effectiveDirective", "blockedURL", "documentURL", "sample" } }]
 * Se guarda solo lo necesario: la directiva, el recurso bloqueado sin query y la ruta de la página sin query
 * (ni tokens ni datos de la URL).
 */

export interface CspReport {
  directive: string;
  blocked: string;
  path: string;
  sample: string | null;
}

type AnyRecord = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Recurso bloqueado: «inline», «eval», «data»… tal cual; las URL, sin query ni fragmento. */
export function cleanBlocked(v: string): string {
  if (!v) return "";
  try {
    const u = new URL(v);
    return `${u.protocol}//${u.host}${u.pathname}`.slice(0, 300);
  } catch {
    return v.slice(0, 60);
  }
}

/** Página: solo la ruta (sin dominio, query ni fragmento). */
export function cleanPath(v: string): string {
  if (!v) return "";
  try {
    return new URL(v).pathname.slice(0, 300);
  } catch {
    return v.split(/[?#]/)[0].slice(0, 300);
  }
}

function one(r: AnyRecord, legacy: boolean): CspReport | null {
  const directive = legacy ? str(r["effective-directive"]) || str(r["violated-directive"]).split(" ")[0] : str(r.effectiveDirective);
  if (!directive || !/^[a-z-]{3,40}$/.test(directive)) return null;
  const sample = str(legacy ? r["script-sample"] : r.sample);
  return {
    directive,
    blocked: cleanBlocked(str(legacy ? r["blocked-uri"] : r.blockedURL)),
    path: cleanPath(str(legacy ? r["document-uri"] : r.documentURL)),
    sample: sample ? sample.slice(0, 120) : null,
  };
}

export function parseCspReports(body: unknown): CspReport[] {
  if (!body || typeof body !== "object") return [];
  if (!Array.isArray(body)) {
    const r = (body as AnyRecord)["csp-report"];
    const x = r && typeof r === "object" ? one(r as AnyRecord, true) : null;
    return x ? [x] : [];
  }
  return body
    .filter((e): e is AnyRecord => !!e && typeof e === "object" && (e as AnyRecord).type === "csp-violation" && typeof (e as AnyRecord).body === "object")
    .map((e) => one(e.body as AnyRecord, false))
    .filter((x): x is CspReport => x !== null);
}
