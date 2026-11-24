import Link from "next/link";
import { Banner, Notice, Panel } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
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
  // App: primero se elige el tipo (el botón central del menú abre aquí); «Influencers de mediano alcance» abre el formulario.
  if (inApp && (await searchParams).tipo !== "mediano") {
    return (
      <>
        <h1 className="vz-app-h1 mb-2">Crear campaña</h1>
        <p className="mb-5 text-[15px] text-muted">¿Qué tipo de campaña quieres lanzar?</p>
        <ul className="space-y-3">
          {TYPES.map((t) => (
            <li key={t.key}>
              {t.soon ? (
                <div className="vz-app-card px-4 py-4 opacity-55" aria-disabled="true">
                  <div className="flex items-start justify-between gap-3"><p className="text-[17px] font-extrabold">{t.title}</p><span className="vz-app-tag shrink-0">Pronto</span></div>
                  <p className="mt-1 text-sm text-muted">{t.text}</p>
                </div>
              ) : (
                <Link href={`/app/artista/campanas/nueva?tipo=${t.key}`} className="vz-app-card block border-2 !border-foreground px-4 py-4">
                  <div className="flex items-start justify-between gap-3"><p className="text-[17px] font-extrabold">{t.title}</p>{t.tag && <span className="vz-app-tag vz-app-tag-navy shrink-0">{t.tag}</span>}</div>
                  <p className="mt-1 text-sm text-muted">{t.text}</p>
                  <span className="vz-app-btn vz-app-btn-sm mt-3 w-full">Empezar</span>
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
  const form = <OrgCampaignForm mode="new" app={inApp} orgId={bundle.org.id} balanceGrossCents={toOrgGross(free + bundle.org.credit_limit_cents, bundle.org.service_pct)} hasCredit={bundle.org.credit_limit_cents > 0} paused={paused} canBudget={bundle.membership.role === "owner"} servicePrices={servicePrices} />;
  // App: asistente de 3 pasos (La canción · Qué tienen que hacer · Presupuesto y fechas), sin panel ni cabecera.
  if (inApp) {
    return (
      <>
        <h1 className="vz-app-h1 mb-4">Influencers de mediano alcance</h1>
        {notApproved ? <p className="vz-app-card mb-4 px-4 py-3 text-sm">Estamos revisando tu cuenta: puedes preparar la campaña, pero no enviarla hasta que la aceptemos.</p> : paused && <p className="vz-app-card mb-4 px-4 py-3 text-sm">{bundle.org.name} está en pausa: no se pueden enviar campañas nuevas hasta que Ritmya la reactive.</p>}
        {form}
      </>
    );
  }
  return (
    <>
      <Link href="/app/artista/campanas" className="mb-4 inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-foreground"><Icon name="arrow" size={14} className="rotate-180" /> Todas las campañas</Link>
      <Banner icon="campaigns" title="Nueva" highlight="campaña" subtitle={`Para ${bundle.org.name}. Cuéntanos el lanzamiento, el brief y el presupuesto; Ritmya la revisa y la publica para los creadores.`} />
      {paused && <div className="mb-6"><Notice tone="warn" title={`${bundle.org.name} está en pausa`}>Mientras esté en pausa no se pueden proponer campañas nuevas. Puedes preparar el lanzamiento y enviarla cuando Ritmya reactive la organización.</Notice></div>}
      {notApproved && <div className="mb-6"><Notice tone="info" title="Estamos revisando tu cuenta">Puedes preparar la campaña, pero no enviarla hasta que aceptemos la cuenta. Te avisamos por email.</Notice></div>}
      <Panel>
        {form}
      </Panel>
    </>
  );
}
