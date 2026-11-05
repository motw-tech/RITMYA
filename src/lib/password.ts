/**
 * Política de contraseñas, la misma en cliente y servidor.
 * Debe coincidir con Supabase → Authentication → Policies/Passwords (y con supabase/config.toml en local):
 * longitud mínima 8 y "Lowercase, uppercase letters, digits and symbols". Supabase rechaza por API lo que no cumple
 * esa configuración, así que nadie puede saltarse la política llamando a Supabase directamente.
 */
export const PASSWORD_MIN = 8;
/** bcrypt solo usa los primeros 72 bytes: más larga no aporta y Supabase la rechaza. */
export const PASSWORD_MAX_BYTES = 72;

const bytes = (p: string) => new TextEncoder().encode(p).length;

/** Símbolos que acepta Supabase: !@#$%^&*()_+-=[]{};'\:"|<>?,./`~ */
const SYMBOLS = /[!@#$%^&*()_+\-=[\]{};'\\:"|<>?,./`~]/;

export const PASSWORD_RULES = [
  { key: "len", label: "Mínimo 8 caracteres", test: (p: string) => [...p].length >= PASSWORD_MIN },
  // Mismos juegos de caracteres que Supabase (GoTrue, "lower_upper_letters_digits_symbols"): solo cuentan los ASCII.
  // Una «Ñ», una vocal con tilde o un «¿» no cuentan allí, así que tampoco aquí: si no, el formulario daría por buena
  // una contraseña que Supabase rechaza después (weak_password).
  { key: "upper", label: "Una mayúscula (A-Z)", test: (p: string) => /[A-Z]/.test(p) },
  { key: "lower", label: "Una minúscula (a-z)", test: (p: string) => /[a-z]/.test(p) },
  { key: "digit", label: "Un número", test: (p: string) => /[0-9]/.test(p) },
  { key: "symbol", label: "Un símbolo (!, @, #, …)", test: (p: string) => SYMBOLS.test(p) },
];

export const passwordTooLong = (p: string) => bytes(p) > PASSWORD_MAX_BYTES;
export const passwordOk = (p: string) => !passwordTooLong(p) && PASSWORD_RULES.every((r) => r.test(p));
export const passwordError = (p: string) =>
  passwordTooLong(p) ? "La contraseña es demasiado larga (máximo 72 caracteres)" : PASSWORD_RULES.filter((r) => !r.test(p)).map((r) => r.label.charAt(0).toLowerCase() + r.label.slice(1)).join(", ");

/** Mensaje completo para formularios: «La contraseña necesita: una mayúscula, un número.» */
export const passwordMessage = (p: string) => (passwordTooLong(p) ? `${passwordError(p)}.` : `La contraseña necesita: ${passwordError(p)}.`);
