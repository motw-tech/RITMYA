import Link from "next/link";
import { Banner, Notice, PageTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgFreeBalance } from "@/lib/campaign-flow";
import { OrgCampaignForm } from "../CampaignForm";
import { toOrgGross } from "@/lib/economics";
import { getServicePrices } from "@/lib/config";
import { isAppRequest } from "@/lib/in-app";

/** Tipos de campaña de la pantalla «Crear» de la app (especificación de RITMYA, A_Crear). */
const TYPES: { key: string; title: string; text: string; tag?: string; soon?: boolean }[] = [
  { key: "mediano", title: "Influencers de mediano alcance", text: "Muchas cuentas a la vez. Ellos te proponen precio. Tú aceptas o contraofertas.", tag: "Más usada" },
  { key: "macro", title: "Macroinfluencers", text: "Perfiles grandes con precio fijo por vídeo.", soon: true },
  { key: "musica", title: "Creadores de contenido de música", text: "Cuentas que hablan de música y recomiendan canciones.", soon: true },
  { key: "eventos", title: "Eventos", text: "Crea contenido con influencers para promocionar tu canción o tu concierto.", soon: true },
];

export default async function NewOrgCampaign({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("artist");
  const inApp = await isAppRequest();
  // Primero se elige el tipo (en la app, el botón central del menú abre aquí; en la web, «+ Crear campaña», desde el
  // 26/11/2026). «Influencers de mediano alcance» abre el formulario. Macroinfluencers sale como «Pronto» en la web y en
  // la app mientras no haya perfiles dados de alta (auditoría de Joan, 05/12/2026); su página sigue en
  // /app/artista/macroinfluencers para cuando se active.
  if ((await searchParams).tipo !== "mediano") {
    const types = TYPES.map((t) => ({ ...t, href: `/app/artista/campanas/nueva?tipo=${t.key}` }));
    return (
      <>
        <PageTitle title="Crear campaña" subtitle="¿Qué tipo de campaña quieres lanzar?" subtitleInApp />
        <ul className="space-y-3 md:grid md:max-w-4xl md:grid-cols-2 md:gap-4 md:space-y-0">
          {types.map((t) => (
            <li key={t.key}>
              {t.soon ? (
                <div className="vz-app-card h-full px-4 py-4 opacity-55 md:px-5 md:py-5" aria-disabled="true">
                  <div className="flex items-start justify-between gap-3"><p className="text-[17px] font-extrabold">{t.title}</p><span className="vz-app-tag shrink-0">Pronto</span></div>
                  <p className="mt-1 text-sm text-muted">{t.text}</p>
                </div>
              ) : (
                <Link href={t.href} className={`vz-app-card flex h-full flex-col px-4 py-4 md:px-5 md:py-5 ${t.tag ? "border-2 !border-foreground" : ""}`}>
                  <div className="flex items-start justify-between gap-3"><p className="text-[17px] font-extrabold">{t.title}</p>{t.tag && <span className="vz-app-tag shrink-0 !border-transparent !bg-brand !text-on-brand">{t.tag}</span>}</div>
                  <p className="mt-1 text-sm text-muted">{t.text}</p>
                  <span className="vz-app-btn vz-app-btn-sm mt-3 w-full md:mt-auto md:translate-y-0">Empezar</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </>
    );
  }
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <Banner icon="campaigns" title="Nueva" highlight="campaña" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  // Parámetros de precio para el ejemplo del CPM (redondeo, mínimo y máximo): sin ellos, los de por defecto.
  // Sin los parámetros de precios (CPM, rangos del creador): el artista no los ve, ni en el payload (auditoría 14/11/2026).
  const [free, servicePrices] = await Promise.all([orgFreeBalance(bundle.org.id), getServicePrices().catch(() => undefined)]);
  // En pausa no se pueden crear campañas (orgGuard): se avisa desde el principio y el formulario sale desactivado.
  // Cuenta sin aceptar (en revisión o rechazada): tampoco (createCampaignOrg lo rechaza).
  const notApproved = bundle.org.review_status !== "approved";
  const paused = bundle.org.status !== "active" || notApproved;
  // Asistente de 3 pasos (La canción · Qué tienen que hacer · Presupuesto y fechas), en la app y, desde el 26/11/2026,
  // también en la web: mismos campos y la misma acción que el formulario de antes.
  return (
    <>
      <PageTitle title="Influencers de mediano alcance" subtitle={`Para ${bundle.org.name}. Ritmya la revisa y la publica para los creadores.`} />
      {/* Web de escritorio: pasos | formulario | resumen (CampaignForm), alineado a la izquierda. */}
      <div className="md:max-w-[1060px]">
        {notApproved ? <p className="vz-app-card mb-4 px-4 py-3 text-sm">Estamos revisando tu cuenta: puedes preparar la campaña, pero no enviarla hasta que la aceptemos.</p> : paused && <p className="vz-app-card mb-4 px-4 py-3 text-sm">{bundle.org.name} está en pausa: no se pueden enviar campañas nuevas hasta que Ritmya la reactive.</p>}
        <OrgCampaignForm mode="new" app orgId={bundle.org.id} balanceGrossCents={toOrgGross(free + bundle.org.credit_limit_cents, bundle.org.service_pct)} hasCredit={bundle.org.credit_limit_cents > 0} paused={paused} canBudget={bundle.membership.role === "owner"} servicePrices={servicePrices} budgetRequired={bundle.membership.role === "owner"} />
      </div>
    </>
  );
}
