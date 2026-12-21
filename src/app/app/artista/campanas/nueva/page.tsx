import Link from "next/link";
import { Notice, PageTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { EVENTS_ENABLED } from "@/lib/events";
import { getMyOrg } from "@/lib/orgs";
import { orgFreeShownCents, orgServicePct } from "@/lib/campaign-flow";
import { OrgCampaignForm } from "../CampaignForm";
import { toOrgGross } from "@/lib/economics";
import { getCommissions, getServicePrices } from "@/lib/config";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { orgBillingStatus } from "@/lib/campaign-publish-rules";
import { reportError } from "@/lib/db";

/** Tipos de campaña de la pantalla «Crear» de la app (especificación de RITMYA, A_Crear). */
const TYPES: { key: string; title: string; text: string; tag?: string; soon?: boolean; href?: string }[] = [
  { key: "mediano", title: "Influencers de mediano alcance", text: "Muchas cuentas a la vez. Ellos te proponen precio. Tú aceptas o contraofertas.", tag: "Más usada" },
  // Activado en el bloque 6a (20/12/2026): Ritmya ya da de alta macroinfluencers con precio fijo.
  { key: "macro", title: "Macroinfluencers", text: "Perfiles grandes con precio fijo por vídeo.", href: "/app/artista/macroinfluencers" },
  // Activado en el bloque 6b (22/12/2026): guion → borrador → publicar, con 24 h por paso.
  { key: "musica", title: "Creadores de contenido de música", text: "Cuentas que hablan de música y recomiendan canciones.", href: "/app/artista/macroinfluencers?tipo=musica" },
  // Activado con el audio de Joan del 18/12/2026: el artista crea el evento y Ritmya lo activa.
  { key: "eventos", title: "Eventos", text: "Listening party, concierto o grabación con influencers. Dinos qué contenido buscas, tu presupuesto y la ciudad, y Ritmya lo activa.", href: "/app/artista/eventos/nuevo" },
];

export default async function NewOrgCampaign({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const s = await requireRole("artist");
  // UI-03: sin organización no se ofrece elegir tipo de campaña; primero hay que vincular la cuenta.
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <PageTitle title="Crear campaña" />
        <Notice tone="warn" title="Primero, vincula tu cuenta" action={<Link href="/app/artista" className="btn-secondary min-h-11 shrink-0">Cómo hacerlo</Link>}>
          Acepta la invitación de tu equipo o escríbenos para crear la organización de tu artista, sello o distribuidora.
        </Notice>
      </>
    );
  }
  // Primero se elige el tipo (en la app, el botón central del menú abre aquí; en la web, «+ Crear campaña», desde el
  // 26/11/2026). «Influencers de mediano alcance» abre el formulario; «Macroinfluencers», su apartado
  // (/app/artista/macroinfluencers, activo desde el bloque 6a); el resto sigue «Pronto».
  if ((await searchParams).tipo !== "mediano") {
    // Sin eventos activos (EVENTS_ENABLED) no se ofrece la tarjeta: llevaría a una página que no existe (B12).
    const types = TYPES.filter((t) => t.key !== "eventos" || EVENTS_ENABLED).map((t) => ({ ...t, href: t.href ?? `/app/artista/campanas/nueva?tipo=${t.key}` }));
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
  // Parámetros de precio para el ejemplo del CPM (redondeo, mínimo y máximo): sin ellos, los de por defecto.
  // Sin los parámetros de precios (CPM, rangos del creador): el artista no los ve, ni en el payload (auditoría 14/11/2026).
  const [free, servicePrices, billing, commissions, flow, servicePct] = await Promise.all([orgFreeShownCents(bundle.org.id), getServicePrices().catch(() => undefined), orgBillingStatus(bundle.org.id).catch((e) => (reportError("nueva campaña: facturación", e, { org: bundle.org.id }), null)), getCommissions(), getCampaignFlow(), orgServicePct(bundle.org.id).catch((e) => (reportError("nueva campaña: % de servicio", e, { org: bundle.org.id }), null))]);
  // UI-3: bolsa de premios y mínimo del asistente desde Parámetros, con el % de servicio de la organización.
  // PERF-04: sin el % de servicio no se enseña una bolsa calculada con un 0 % inventado (el asistente la omite).
  const wizard = servicePct == null ? undefined : { prizePct: Number(commissions.prize_pool_pct) || 0, prizeCapEur: Number(commissions.prize_pool_max_eur) || 0, servicePct, minBudgetEur: Number(flow.min_budget_eur) || 0 };
  // En pausa no se pueden crear campañas (orgGuard): se avisa desde el principio y el formulario sale desactivado.
  // Cuenta sin aceptar o plazo fiscal vencido (UI-9, UI-10): se puede preparar, pero no enviar (createCampaignOrg
  // lo rechaza igualmente); se dice desde el principio, no al final del paso 3.
  const notApproved = bundle.org.review_status !== "approved";
  const paused = bundle.org.status !== "active";
  const overdue = !!billing && !billing.fiscal && billing.fiscal_overdue;
  const submitBlocked = notApproved
    ? bundle.org.review_status === "rejected" ? "No hemos podido aceptar la cuenta: no se pueden enviar campañas." : "Podrás enviarla cuando aceptemos tu cuenta. Te avisamos por email."
    : overdue ? "Completa los datos fiscales de la organización para poder enviarla." : undefined;
  // Asistente de 3 pasos (La canción · Qué tienen que hacer · Presupuesto y fechas), en la app y, desde el 26/11/2026,
  // también en la web: mismos campos y la misma acción que el formulario de antes.
  return (
    <>
      <PageTitle title="Influencers de mediano alcance" subtitle={`Para ${bundle.org.name}. Ritmya la revisa y la publica para los creadores.`} />
      {/* Web de escritorio: pasos | formulario | resumen (CampaignForm), alineado a la izquierda. */}
      <div className="md:max-w-[1060px]">
        {notApproved ? <p className="vz-app-card mb-4 px-4 py-3 text-sm">{bundle.org.review_status === "rejected" ? "No hemos podido aceptar tu cuenta: no se pueden enviar campañas." : "Estamos revisando tu cuenta: puedes preparar la campaña, pero no enviarla hasta que la aceptemos."}</p> : paused ? <p className="vz-app-card mb-4 px-4 py-3 text-sm">{bundle.org.name} está en pausa: no se pueden enviar campañas nuevas hasta que Ritmya la reactive.</p> : overdue && (
          <div className="mb-4"><Notice tone="danger" title="Faltan vuestros datos fiscales" action={bundle.membership.role === "owner" ? <Link href="/app/artista/organizacion" className="btn-secondary min-h-11 shrink-0">Completarlos</Link> : undefined}>Ha pasado el plazo de 7 días: puedes preparar la campaña, pero no enviarla hasta completarlos{bundle.membership.role === "owner" ? "." : ". Los rellena el responsable de la organización."}</Notice></div>
        )}
        <OrgCampaignForm mode="new" app orgId={bundle.org.id} balanceGrossCents={free.free + toOrgGross(bundle.org.credit_limit_cents, free.paidInPct)} hasCredit={bundle.org.credit_limit_cents > 0} paused={paused} submitBlocked={submitBlocked} wizard={wizard} canBudget={bundle.membership.role === "owner"} servicePrices={servicePrices} budgetRequired={bundle.membership.role === "owner"} />
      </div>
    </>
  );
}
