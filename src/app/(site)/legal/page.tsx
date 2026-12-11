import type { Metadata } from "next";
import { Container, Hero } from "@/components/site/ui";
import { LEGAL_SECTIONS } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { legalContent, LegalSections } from "@/components/site/LegalSections";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("legal", { title: "Legal", description: "Aviso legal, privacidad, cookies y términos de Ritmya.", path: "/legal" });
}

/*
  Textos legales editables en Admin → Web → Legal (datos del titular como campos y cada sección en markdown sencillo).
  Los datos del titular que falten no se muestran (nunca corchetes ni huecos); si faltan nombre o NIF, la página lo
  dice («Datos del titular pendientes de completar») y el editor y la salud del sistema avisan de lo pendiente.
  Las comisiones salen de Parámetros. Secciones con ancla: #aviso, #privacidad, #cookies, #terminos, #terminos-artistas.
*/
export default async function LegalPage() {
  const content = await legalContent();
  const { meta, updated } = content;
  return (
    <>
      <Hero eyebrow={meta.eyebrow || "Legal"} title={meta.title || "Aviso legal, privacidad y términos."} intro={meta.intro || undefined} />
      <Container className="r-rule grid gap-10 py-14 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <div className="lg:sticky lg:top-28">
            <p className="r-mono text-[11px] text-muted">Última actualización · {updated}</p>
            <nav aria-label="Secciones" className="mt-6 flex flex-col gap-1 border-l border-[var(--rule)]">
              {LEGAL_SECTIONS.map((s, i) => (
                <a key={s.id} href={`#${s.id}`} className="-ml-px flex gap-3 border-l border-transparent py-1.5 pl-4 text-[15px] text-muted hover:border-brand hover:text-foreground">
                  <span className="r-mono pt-0.5 text-[10px] text-brand-ink">{String(i + 1).padStart(2, "0")}</span>
                  {s.title}
                </a>
              ))}
            </nav>
          </div>
        </aside>
        <div className="min-w-0 max-w-3xl text-muted [overflow-wrap:anywhere] lg:col-span-9 [&_h2]:mt-12 [&_h2]:first:mt-0 [&_h2]:scroll-mt-20 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:text-foreground [&_h3]:mt-6 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-foreground [&_p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
        <LegalSections content={content} />
        </div>
      </Container>
    </>
  );
}
