import Link from "next/link";
import { redirect } from "next/navigation";
import { Card, KpiTile, PageTitle, StatusBadge } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { formatEur, formatNumber } from "@/lib/pricing";

export default async function CreatorHome() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  if (creator.review_status === "incomplete") redirect("/app/creador/onboarding");
  const main = primaryAccount(accounts);

  return (
    <>
      <PageTitle title={`Hola, ${creator.display_name ?? s.profile.full_name ?? ""}`} intro="Tu panel de creador." />
      <div className="grid gap-4 sm:grid-cols-3">
        <KpiTile label="Estado del perfil" value={creator.review_status === "approved" ? "Activo" : creator.review_status === "pending" ? "En revisión" : "Revisar"} hint={creator.review_status === "pending" ? "Revisamos tu perfil en 24 horas." : undefined} />
        <KpiTile label="Tu precio por vídeo" value={formatEur(creator.price_cents)} hint={creator.suggested_price_cents ? `Sugerido: ${formatEur(creator.suggested_price_cents)}` : "Sin métricas verificadas"} />
        <KpiTile label="Mediana de views (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `${main.platform} · @${main.handle}` : undefined} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Estado">
          <StatusBadge status={creator.review_status} />
          {creator.review_status === "pending" && <p className="mt-3 text-sm text-muted">Estamos comprobando que tu cuenta es real y tu contenido tiene cara. Mientras tanto puedes ver las campañas, pero no solicitar.</p>}
          {creator.review_status === "rejected" && <p className="mt-3 text-sm text-muted">{creator.review_note || "No hemos podido aprobar tu perfil. Escríbenos si crees que es un error."}</p>}
          {creator.review_status === "approved" && <p className="mt-3 text-sm text-muted">Tu perfil está activo. Cuando haya campañas que encajen con tu nicho te avisaremos por email.</p>}
        </Card>
        <Card title="Siguientes pasos">
          <ul className="space-y-2 text-sm">
            <li>
              <Link href="/app/creador/perfil" className="text-brand hover:underline">Revisa tu perfil y tu precio →</Link>
            </li>
            <li>
              <Link href="/app/creador/campanas" className="text-brand hover:underline">Mira las campañas disponibles →</Link>
            </li>
          </ul>
        </Card>
      </div>
    </>
  );
}
