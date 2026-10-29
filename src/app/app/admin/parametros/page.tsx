import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ConfigForm } from "../contenido/ConfigForm";

const KEYS = [
  { key: "pricing", title: "Precio sugerido por vídeo", help: "cpm_eur (€ por 1.000 views), min_eur, max_eur, round_to_eur, min_videos (mínimo de vídeos en 30 días), creator_min_pct y creator_max_pct (margen del creador sobre el sugerido)." },
  { key: "commissions", title: "Comisiones y bolsas", help: "artist_pct (comisión al artista), creator_pct (al creador), fixed_pool_pct y bonus_pool_pct (reparto del neto), bonus_multiplier (objetivo = media × este valor), bonus_pct_of_price." },
];

export default async function AdminParams() {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: rows } = await admin.from("config").select("*");
  const byKey = new Map((rows ?? []).map((r) => [r.key, r]));
  return (
    <>
      <PageTitle title="Precios y comisiones" intro="Reglas del marketplace. Cambian el precio sugerido a los creadores y la calculadora de la web." />
      <div className="grid gap-6 lg:grid-cols-2">
        {KEYS.map((k) => (
          <Card key={k.key} title={k.title}>
            <p className="help mb-2">{k.help}</p>
            <ConfigForm configKey={k.key} initial={JSON.stringify(byKey.get(k.key)?.value ?? {}, null, 2)} />
          </Card>
        ))}
      </div>
    </>
  );
}
