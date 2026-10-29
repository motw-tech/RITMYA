import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConfigForm } from "./ConfigForm";

const KEYS = [
  { key: "public.home_stats", title: "Cifras de la home", help: "creators, videos, views. Si todo es 0, la franja no se muestra.", empty: "{}" },
  { key: "public.brands", title: "Artistas, sellos y marcas (home)", help: "Lista de {name, kind, handle}. Vacía = se muestran los tres bloques genéricos.", empty: "[]" },
  { key: "public.testimonials", title: "Testimonios (home)", help: "Lista de {name, role, quote, handle}. Vacía = la sección no se muestra.", empty: "[]" },
  { key: "public.faq", title: "Preguntas frecuentes", help: "Lista de {q, a}. Vacía = se usan las preguntas por defecto.", empty: "[]" },
  { key: "public.cases", title: "Casos de éxito (/casos)", help: "Lista de {artist, song, creators, videos, views, cpm_eur, note}", empty: "[]" },
];

export default async function AdminContent() {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: rows } = await admin.from("config").select("*");
  const byKey = new Map((rows ?? []).map((r) => [r.key, r]));
  return (
    <>
      <PageTitle title="Contenido de la landing" intro="Textos y datos que ve el público. Los valores son JSON; si hay un error de formato no se guarda. Los vídeos del móvil tienen su propia pantalla." />
      <div className="grid gap-6 lg:grid-cols-2">
        {KEYS.map((k) => (
          <Card key={k.key} title={k.title}>
            <p className="help mb-2">{k.help}</p>
            <ConfigForm configKey={k.key} initial={JSON.stringify(byKey.get(k.key)?.value ?? JSON.parse(k.empty), null, 2)} />
          </Card>
        ))}
      </div>
    </>
  );
}
