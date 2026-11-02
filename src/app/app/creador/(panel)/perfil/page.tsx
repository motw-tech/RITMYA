import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, PageTitle, StatusBadge } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { getPricingParams } from "@/lib/config";
import { formatEur, formatNumber } from "@/lib/pricing";
import { PriceForm } from "./PriceForm";

export default async function CreatorProfile() {
  const s = await requireRole("creator");
  const [bundle, params] = await Promise.all([getMyCreator(s.userId), getPricingParams()]);
  if (!bundle) redirect("/app");
  const { creator, accounts } = bundle;
  if (creator.review_status === "incomplete") redirect("/app/creador/onboarding");

  return (
    <>
      <PageTitle title="Mi perfil y tarifa" intro="Lo que ven los artistas cuando solicitas una campaña." actions={<StatusBadge status={creator.review_status} />} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Cuentas">
          <ul className="divide-y divide-border text-sm">
            {accounts.map((a) => (
              <li key={a.id} className="py-3">
                <p className="font-medium capitalize">{a.platform} · @{a.handle}</p>
                <p className="text-xs text-muted">
                  {formatNumber(a.followers)} seguidores · mediana {formatNumber(a.median_views_30d)} views · {a.verified ? "verificado" : "sin verificar"}
                  {a.measured_at ? ` · medido el ${new Date(a.measured_at).toLocaleDateString("es-ES")}` : ""}
                </p>
              </li>
            ))}
          </ul>
          <Link href="/app/creador/onboarding" className="btn-secondary mt-4">
            Añadir o cambiar cuentas
          </Link>
        </Card>
        <Card title="Precio por vídeo">
          <p className="text-sm text-muted">
            Sugerido: <strong className="text-foreground">{formatEur(creator.suggested_price_cents)}</strong>
            {creator.suggested_price_cents ? ` · puedes fijar del ${params.creator_min_pct} % al ${params.creator_max_pct} %` : ""}
          </p>
          <PriceForm currentEur={creator.price_cents ? creator.price_cents / 100 : null} />
        </Card>
        <Card title="Contenido">
          <p className="text-sm"><span className="text-muted">Nicho:</span> {creator.niches.join(", ") || "—"}</p>
          <p className="mt-1 text-sm"><span className="text-muted">Idioma:</span> {creator.content_language}</p>
          <p className="mt-1 text-sm"><span className="text-muted">Campañas de marcas (UGC):</span> {creator.accepts_ugc ? "sí" : "no"}</p>
          {creator.portfolio_urls.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm">
              {creator.portfolio_urls.map((u) => (
                <li key={u}><a className="text-brand hover:underline" href={u} target="_blank" rel="noreferrer">{u}</a></li>
              ))}
            </ul>
          )}
          <Link href="/app/creador/onboarding" className="btn-secondary mt-4">
            Editar
          </Link>
        </Card>
      </div>
    </>
  );
}
