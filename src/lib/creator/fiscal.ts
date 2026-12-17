/**
 * Validación de los datos fiscales del creador (#233): IBAN con dígito de control (mod 97) y longitud por país,
 * y NIF/NIE/CIF españoles con su letra o dígito de control. Sin dependencias: se usa en cliente y servidor.
 */

/** Longitud del IBAN por país (registro SWIFT). Países fuera de la lista: 15–34. */
const IBAN_LENGTH: Record<string, number> = {
  AD: 24, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24, FI: 18, FR: 27, GB: 22, GI: 23,
  GR: 27, HR: 21, HU: 28, IE: 22, IS: 26, IT: 27, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28,
  PT: 25, RO: 24, SE: 24, SI: 19, SK: 24, SM: 27, VA: 22, DO: 28, BR: 29,
};

export const cleanIban = (v: string) => v.replace(/[\s-]+/g, "").toUpperCase();

export function ibanError(raw: string): string | null {
  const iban = cleanIban(raw);
  // Cada problema con su mensaje, en este orden: antes «ES12 3456» decía que fallaba el inicio cuando lo que pasa es
  // que es corto (auditoría de Joan, 05/12/2026).
  if (!/^[A-Z]{2}\d{2}/.test(iban)) return "El IBAN empieza por dos letras del país y dos dígitos (ES00 0000…).";
  if (!/^[A-Z0-9]+$/.test(iban)) return "El IBAN solo lleva letras y números. Revisa que no se haya colado otro carácter.";
  const len = IBAN_LENGTH[iban.slice(0, 2)];
  if (len && iban.length !== len) return `Un IBAN de ${iban.slice(0, 2)} tiene ${len} caracteres y este tiene ${iban.length}.`;
  if (!len && (iban.length < 15 || iban.length > 34)) return `Un IBAN tiene entre 15 y 34 caracteres y este tiene ${iban.length}.`;
  // mod 97 sobre el IBAN reordenado y con las letras pasadas a números (A = 10 … Z = 35).
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const n = ch >= "A" && ch <= "Z" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rest = (rest * 10 + Number(d)) % 97;
  }
  if (rest !== 1) return "El IBAN no es correcto (los dígitos de control no cuadran). Revísalo.";
  return sepaIbanError(iban);
}

/**
 * Países con IBAN de la zona SEPA: los cobros se pagan solo por transferencia SEPA (remesa o Adyen). UE, EEE, Suiza,
 * Reino Unido, Mónaco, San Marino, Andorra, Ciudad del Vaticano y Gibraltar.
 */
export const SEPA_IBAN_COUNTRIES: ReadonlySet<string> = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT",
  "NL", "PL", "PT", "RO", "SE", "SI", "SK", "IS", "LI", "NO", "CH", "GB", "MC", "SM", "AD", "VA", "GI",
]);

export const isSepaIban = (raw: string | null | undefined) => SEPA_IBAN_COUNTRIES.has(cleanIban(raw ?? "").slice(0, 2));

/** null si el IBAN es de la zona SEPA; si no, el motivo para el creador. */
export function sepaIbanError(raw: string): string | null {
  return isSepaIban(raw) ? null : "De momento solo pagamos a cuentas con IBAN de la zona SEPA (Unión Europea, Suiza, Reino Unido, Noruega…). Indica una cuenta de uno de esos países.";
}

/**
 * ¿Es un IBAN de Revolut? (17/11/2026: cobrar a Revolut es gratis; a otro banco, con la comisión de transferencia.)
 * Por el código de entidad: Revolut Bank UAB en Lituania (LT·· 32500), sus sucursales en España (ES·· 1583),
 * Irlanda (IE·· REVO) y Francia (FR·· 28233) y Revolut Ltd en Reino Unido (GB·· REVO). La misma regla que
 * public.is_revolut_iban en SQL, que es la que decide la comisión.
 */
export function isRevolutIban(raw: string | null | undefined): boolean {
  const iban = cleanIban(raw ?? "");
  const cc = iban.slice(0, 2);
  if (cc === "LT") return iban.slice(4, 9) === "32500";
  if (cc === "ES") return iban.slice(4, 8) === "1583";
  if (cc === "FR") return iban.slice(4, 9) === "28233";
  if (cc === "IE" || cc === "GB") return iban.slice(4, 8) === "REVO";
  return false;
}

/**
 * ¿Puede corregir el IBAN con este cobro abierto? Solo si la transferencia se devolvió (returned_at) y no está ya en
 * una remesa ni en una transferencia de Adyen (se pagaría al IBAN anterior).
 */
export const ibanFixable = (p: { returned_at: string | null; batch_id: string | null; transfer_provider_ref: string | null; transfer_claimed_at: string | null }) =>
  !!p.returned_at && !p.batch_id && !p.transfer_provider_ref && !p.transfer_claimed_at;

/** "ES12 3456 …" con los 4 últimos visibles: para avisos y registros. */
export const maskIban = (raw: string | null | undefined) => {
  const iban = cleanIban(raw ?? "");
  return iban ? `${iban.slice(0, 4)} ···· ${iban.slice(-4)}` : "—";
};

/**
 * Espera tras cambiar el IBAN desde el admin (SEC-2 de la auditoría de Claude, 17/12/2026): durante 72 h no se paga a ese
 * IBAN, para que el creador (avisado por correo) pueda reaccionar si no lo esperaba. Se guarda en sus datos fiscales
 * (iban_changed_by_admin_at) y desaparece cuando el creador vuelve a guardarlos él mismo.
 */
export const ADMIN_IBAN_HOLD_HOURS = 72;
export function adminIbanHoldUntil(fiscal: unknown, now = Date.now()): Date | null {
  const at = (fiscal as { iban_changed_by_admin_at?: string } | null)?.iban_changed_by_admin_at;
  const t = at ? Date.parse(at) : NaN;
  if (!Number.isFinite(t)) return null;
  const until = t + ADMIN_IBAN_HOLD_HOURS * 3_600_000;
  return until > now ? new Date(until) : null;
}
export const adminIbanHoldText = (until: Date) =>
  `El IBAN lo cambió alguien de Ritmya: por seguridad no se paga hasta el ${until.toLocaleString("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" })} (72 h), salvo que el creador lo confirme guardando sus datos.`;

/** NIF/CIF con solo los 3 últimos caracteres: para quien no gestiona cobros (SEC-04 de la auditoría de Codex). */
export const maskTaxId = (raw: string | null | undefined) => {
  const v = (raw ?? "").replace(/\s+/g, "").toUpperCase();
  return v ? `···${v.slice(-3)}` : "—";
};

const NIF_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";

/** NIF (DNI + letra), NIE (X/Y/Z + 7 dígitos + letra) o CIF (letra + 7 dígitos + control). null si es válido. */
export function spanishTaxIdError(raw: string): string | null {
  const v = raw.replace(/[\s.-]+/g, "").toUpperCase();
  if (/^\d{8}[A-Z]$/.test(v)) {
    return NIF_LETTERS[Number(v.slice(0, 8)) % 23] === v[8] ? null : "La letra del NIF no corresponde al número.";
  }
  if (/^[XYZ]\d{7}[A-Z]$/.test(v)) {
    const n = Number(String("XYZ".indexOf(v[0])) + v.slice(1, 8));
    return NIF_LETTERS[n % 23] === v[8] ? null : "La letra del NIE no corresponde al número.";
  }
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(v)) {
    const digits = v.slice(1, 8);
    let sum = 0;
    for (let i = 0; i < 7; i++) {
      const d = Number(digits[i]);
      if (i % 2 === 0) {
        const x = d * 2;
        sum += Math.floor(x / 10) + (x % 10);
      } else sum += d;
    }
    const control = (10 - (sum % 10)) % 10;
    const letter = "JABCDEFGHI"[control];
    const last = v[8];
    // Según el tipo de entidad, el control es letra, número o cualquiera de los dos.
    const ok = "PQRSNW".includes(v[0]) ? last === letter : "ABEH".includes(v[0]) ? last === String(control) : last === letter || last === String(control);
    return ok ? null : "El dígito de control del CIF no es correcto.";
  }
  return "Escribe un NIF (12345678Z), NIE (X1234567L) o CIF (B12345678) válido.";
}

/** Normaliza el identificador fiscal para guardarlo (sin espacios ni guiones, en mayúsculas). */
export const cleanTaxId = (v: string) => v.replace(/[\s.-]+/g, "").toUpperCase();

/** Usuario de Revolut (revtag) sin la @ y en minúsculas: «@Sergio.PM» → «sergio.pm». */
export const cleanRevolutTag = (raw: string) => raw.trim().replace(/^@+/, "").replace(/\s+/g, "").toLowerCase();
/** Error del usuario de Revolut ya limpio, o null: letras, números, punto, guion o guion bajo, de 3 a 32. */
export function revolutTagError(tag: string): string | null {
  if (!tag) return null;
  return /^[a-z0-9._-]{3,32}$/.test(tag) ? null : "Tu usuario de Revolut solo lleva letras, números, punto o guiones (por ejemplo, @sergiopm).";
}
