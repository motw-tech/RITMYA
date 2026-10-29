import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConfigForm } from "./ConfigForm";

const KEYS = [
  { key: "pricing", title: "Precio sugerido", help: "cpm_eur (€ por 1.000 views), min_eur, max_eur, round_to_eur, min_videos, creator_min_pct, creator_max_pct" },
  { key: "commissions", title: "Comisiones y bolsas", help: "artist_pct, creator_pct, fixed_pool_pct, bonus_pool_pct, bonus_multiplier, bonus_pct_of_price" },
  { key: "public.home_stats", title: "Cifras de la home", help: "creators, videos, views. Si todo es 0, la franja no se muestra." },
  { key: "public.faq", title: "Preguntas frecuentes", help: "Lista de {q, a}. Vacía = se usan las preguntas por defecto." },
  { key: "public.cases", title: "Casos de éxito", help: "Lista de {artist, song, creators, videos, views, cpm_eur, note}" },
  { key: "public.hero_videos", title: "Vídeos del móvil de la home", help: "Lista de {src (URL mp4 vertical), poster, handle, caption, sound, likes, comments, shares}. Sube los mp4 en Supabase → Storage → bucket media y pega la URL pública. Vacía = tarjetas ilustrativas." },
  { key: "public.brands", title: "Artistas, sellos y marcas (home)", help: "Lista de {name, kind, handle}. Vacía = se muestran los tres bloques genéricos." },
  { key: "public.testimonials", title: "Testimonios (home)", help: "Lista de {name, role, quote, handle}. Vacía = la sección no se muestra." },
];

export default async function AdminContent() {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: rows } = await admin.from("config").select("*");
  const byKey = new Map((rows ?? []).map((r) => [r.key, r]));
  return (
    <>
      <PageTitle title="Contenido y parámetros" intro="Todo lo que cambia sin tocar código. Los valores son JSON; si hay un error de formato no se guarda." />
      <div className="grid gap-6 lg:grid-cols-2">
        {KEYS.map((k) => (
          <Card key={k.key} title={k.title}>
            <p className="help mb-2">{k.help}</p>
            <ConfigForm configKey={k.key} initial={JSON.stringify(byKey.get(k.key)?.value ?? (k.key.startsWith("public.") && k.key !== "public.home_stats" ? [] : {}), null, 2)} />
          </Card>
        ))}
      </div>
    </>
  );
}
