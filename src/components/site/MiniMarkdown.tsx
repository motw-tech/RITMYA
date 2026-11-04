import type { ReactNode } from "react";
import { SiteLink } from "@/components/site/ui";

/**
 * Markdown mínimo para los textos legales editables: párrafos, listas "- ", subtítulos "### ", **negrita** y [enlaces](destino).
 * Se convierte a elementos de React (nunca HTML crudo), así que no se puede inyectar HTML; los enlaces pasan por SiteLink
 * (solo destinos permitidos).
 */
function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={`${key}-b${i++}`} className="font-semibold text-foreground">{m[1]}</strong>);
    else
      out.push(
        <SiteLink key={`${key}-a${i++}`} href={m[3]} className="text-brand-ink underline underline-offset-2">
          {m[2]}
        </SiteLink>,
      );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function MiniMarkdown({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const nodes: ReactNode[] = [];
  blocks.forEach((block, bi) => {
    const lines = block.split("\n");
    let para: string[] = [];
    let list: string[] = [];
    const flush = (k: string) => {
      if (para.length) nodes.push(<p key={`${k}-p`}>{inline(para.join(" "), `${k}-p`)}</p>);
      if (list.length)
        nodes.push(
          <ul key={`${k}-l`}>
            {list.map((li, j) => (
              <li key={j}>{inline(li, `${k}-l${j}`)}</li>
            ))}
          </ul>,
        );
      para = [];
      list = [];
    };
    lines.forEach((line, li) => {
      const k = `${bi}-${li}`;
      if (line.startsWith("### ")) {
        flush(k);
        nodes.push(<h3 key={`${k}-h`}>{inline(line.slice(4), `${k}-h`)}</h3>);
      } else if (/^[-*] /.test(line)) {
        if (para.length) flush(`${k}-pp`);
        list.push(line.slice(2));
      } else {
        if (list.length) flush(`${k}-ll`);
        para.push(line);
      }
    });
    flush(`${bi}-end`);
  });
  return <>{nodes}</>;
}
