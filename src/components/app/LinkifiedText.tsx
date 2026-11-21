/**
 * Texto libre (brief, reglas…) con los enlaces que escribe el artista convertidos en enlaces pulsables (20/11/2026):
 * antes salían como texto y en el móvil no se podían abrir las referencias de TikTok. Solo http(s); el texto se pinta
 * tal cual (React escapa lo demás).
 */
const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+\.[a-z]{2,}[^\s<>"']*)/gi;
/** Signos que suelen ir pegados al final de un enlace en una frase y no son parte de él. */
const TRAILING = /[.,;:!?)\]»”]+$/;

export function LinkifiedText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    let raw = m[0];
    const tail = raw.match(TRAILING)?.[0] ?? "";
    if (tail) raw = raw.slice(0, -tail.length);
    if (start > last) parts.push(text.slice(last, start));
    const href = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    parts.push(
      <a key={start} href={href} target="_blank" rel="noreferrer noopener" className="break-all text-brand-ink underline underline-offset-2">
        {raw}
      </a>,
    );
    last = start + raw.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
