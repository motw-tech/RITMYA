/**
 * Id (`sub`) del usuario a partir de la cookie de sesión de Supabase, SIN verificar la firma (#440). Solo sirve para
 * adelantar la lectura del perfil mientras getUser() valida la sesión. La cookie es `sb-<ref>-auth-token` o, si es
 * grande, varios trozos `sb-<ref>-auth-token.0`, `.1`…; su valor puede llevar el prefijo «base64-». Si algo no tiene
 * el formato esperado, devuelve null.
 */
export function subFromAuthCookies(cookies: { name: string; value: string }[]): string | null {
  try {
    const all = cookies.filter((c) => /^sb-[^.]+-auth-token(\.\d+)?$/.test(c.name));
    if (!all.length) return null;
    const base = all[0].name.replace(/\.\d+$/, "");
    const whole = all.find((c) => c.name === base);
    const raw = whole
      ? whole.value
      : all
          .filter((c) => c.name.startsWith(`${base}.`))
          .sort((a, b) => Number(a.name.slice(base.length + 1)) - Number(b.name.slice(base.length + 1)))
          .map((c) => c.value)
          .join("");
    const json = raw.startsWith("base64-") ? Buffer.from(raw.slice(7), "base64url").toString("utf8") : raw;
    const token = (JSON.parse(json) as { access_token?: unknown }).access_token;
    const payload = typeof token === "string" ? token.split(".")[1] : null;
    if (!payload) return null;
    const sub = (JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { sub?: unknown }).sub;
    return typeof sub === "string" && sub ? sub : null;
  } catch {
    return null;
  }
}
