/**
 * Textos de los avisos (funciones puras, con tests): saludo, mayúscula/minúscula del cuerpo y emails a los que
 * no se puede escribir.
 */

/** Dominio de las cuentas anonimizadas por la baja (src/lib/account-deletion.ts): no se les escribe. */
const ANONYMIZED_DOMAIN = "@usuarios.viralizamos.invalid";

/** El email si se le puede escribir; null si no hay o es de una cuenta anonimizada (no es un error reintentable). */
export function deliverableEmail(email: string | null | undefined): string | null {
  const e = email?.trim();
  if (!e || e.toLowerCase().endsWith(ANONYMIZED_DOMAIN)) return null;
  return e;
}

/** "Hola Ana, …" o "Hola, …" si no hay nombre (#253). */
export const hello = (name: string | null | undefined, text: string) => `Hola${name?.trim() ? ` ${name.trim().split(" ")[0]}` : ""}, ${text}`;

/**
 * Palabras con las que empiezan los avisos que van en minúscula tras el saludo («Hola Ana, la campaña…»). Lo que no
 * está aquí se deja como viene: nombres propios («Viralizamos ha…», «Lucía ha subido…»).
 */
const COMMON_STARTS = new Set([
  "a", "al", "antes", "aún", "con", "de", "del", "desde", "el", "en", "esta", "este", "ha", "han", "hay", "hemos", "la", "las", "lo", "los",
  "no", "para", "por", "se", "si", "sus", "te", "tu", "tus", "un", "una", "unos", "unas", "vuestra", "vuestro", "ya",
]);

/** Primera letra en minúscula si el texto empieza por una palabra corriente (para ir tras «Hola Ana, »). */
export function lowerStart(text: string): string {
  const word = /^\p{L}+/u.exec(text)?.[0];
  if (!word || !COMMON_STARTS.has(word.toLowerCase()) || word !== word[0] + word.slice(1).toLowerCase()) return text;
  return text[0].toLowerCase() + text.slice(1);
}

/** Primera letra en mayúscula (cuerpo del aviso en el panel, que no lleva saludo). */
export const upperStart = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);
