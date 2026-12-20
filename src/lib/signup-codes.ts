/**
 * Códigos de tipo de alta (bloque 6a, decidido el 18 y el 20/12/2026): quien se registra como creador con uno de estos
 * códigos en «¿Te ha invitado alguien?» queda marcado como macroinfluencer o creador de contenido de música y dice cuánto
 * cobra por vídeo. Ritmya lo revisa y le pone la marca (con su precio) desde su ficha. Mayúsculas y minúsculas dan igual.
 */
export const SIGNUP_CODES = { ritmyamacro: "macro", ritmyamusica: "music" } as const;

export type SignupCode = (typeof SIGNUP_CODES)[keyof typeof SIGNUP_CODES];

/** El tipo de alta de un código, o null si no es uno de ellos (entonces es un código de invitación normal). */
export function signupCodeOf(raw: string | null | undefined): SignupCode | null {
  const k = (raw ?? "").trim().toLowerCase() as keyof typeof SIGNUP_CODES;
  return SIGNUP_CODES[k] ?? null;
}

export const SIGNUP_CODE_LABEL: Record<SignupCode, string> = { macro: "macroinfluencer", music: "creador de contenido de música" };
