import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_FAQ, getHomeStats, getList, getTestimonials } from "@/lib/config";
import { CasesForm, FaqForm, StatsForm, TestimonialsForm, type CaseRow } from "./Forms";
import type { FaqItem } from "@/lib/config";

interface CaseItem {
  artist: string;
  song?: string;
  creators?: number;
  videos?: number;
  views?: number;
  cpm_eur?: number;
  note?: string;
}

export default async function AdminContent() {
  await requireRole("admin");
  const [stats, testimonials, faq, cases] = await Promise.all([getHomeStats(), getTestimonials(), getList<FaqItem>("public.faq"), getList<CaseItem>("public.cases")]);
  const caseRows: CaseRow[] = cases.map((c) => ({
    artist: c.artist ?? "",
    song: c.song ?? "",
    creators: c.creators != null ? String(c.creators) : "",
    videos: c.videos != null ? String(c.videos) : "",
    views: c.views != null ? String(c.views) : "",
    cpm_eur: c.cpm_eur != null ? String(c.cpm_eur) : "",
    note: c.note ?? "",
  }));
  return (
    <>
      <PageTitle title="Contenido de la landing" intro="Cifras, testimonios, preguntas frecuentes y casos de éxito. Cada bloque se guarda por separado. El hero, la presentación y los pasos están en Portada." />
      <div className="space-y-6">
        <Card title="Cifras de la home">
          <p className="help mb-3">Si pones números, en el hero aparece la píldora “+N creadores ya se han unido” en lugar del texto pequeño. Con todo a 0 no se muestra.</p>
          <StatsForm initial={stats} />
        </Card>
        <Card title="Testimonios (home)">
          <p className="help mb-3">Frases de creadores y artistas. Si hay alguno, aparece la sección “Lo que cuentan creadores y artistas” antes de las preguntas.</p>
          <TestimonialsForm initial={testimonials} />
        </Card>
        <Card title="Preguntas frecuentes">
          <p className="help mb-3">Las FAQ de la home. Si no has guardado ninguna, se muestran estas por defecto; edítalas y guarda.</p>
          <FaqForm initial={faq} defaults={DEFAULT_FAQ} />
        </Card>
        <Card title="Casos de éxito (página /casos)">
          <p className="help mb-3">Una ficha por campaña real: artista, canción y resultados. Los números que dejes vacíos no se muestran.</p>
          <CasesForm initial={caseRows} />
        </Card>
      </div>
    </>
  );
}
