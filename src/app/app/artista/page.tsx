import Link from "next/link";
import { Banner, EmptyState, LinkRow, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyOrg, getOrgCampaigns } from "@/lib/orgs";
import { CAMPAIGN_STATUS, orgTypeLabel } from "@/lib/org-types";
import { formatEur } from "@/lib/pricing";
import { orgBalance } from "@/lib/campaign-flow";

export default async function ArtistHome() {
  const s = await requireRole("artist");
  const [bundle, panel] = await Promise.all([getMyOrg(s.userId), getPanelContent()]);
  const first = (s.profile.full_name ?? "").split(" ")[0];
  if (!bundle) {
    return (
      <>
        <Banner icon="home" title={`Hola, ${first}`} highlight="👋" subtitle="Tu cuenta todavía no está asignada a ningún artista, sello o distribuidora." />
        <Notice tone="warn" title="Falta vincular tu cuenta">Escríbenos a {panel.support_email} y te añadimos al equipo de tu organización en un momento.</Notice>
      </>
    );
  }
  const { org } = bundle;
  const [campaigns, balance] = await Promise.all([getOrgCampaigns(org.id), orgBalance(org.id)]);
  const pending = campaigns.filter((c) => c.status === "pending_approval");
  const active = campaigns.filter((c) => c.status === "active" || c.status === "approved");
  return (
    <>
      <Banner icon="home" title={`Hola, ${first}`} highlight="👋" subtitle={`Panel de ${org.name} (${orgTypeLabel(org.type).toLowerCase()}). Aquí apruebas campañas y sigues a los creadores.`} />
      {pending.length > 0 && (
        <div className="mb-6">
          <Notice tone="warn" title={`${pending.length} campaña${pending.length > 1 ? "s" : ""} esperando tu aprobación`} action={<Link href={`/app/artista/campanas/${pending[0].id}`} className="btn-primary text-xs">Revisar</Link>}>
            Mira el brief y apruébala para que los creadores empiecen a hacer vídeos.
          </Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="campaigns" label="Campañas en marcha" value={active.length} hint={`${campaigns.length} en total`} tone="brand" />
        <Tile icon="clock" label="Esperando aprobación" value={pending.length} hint="Tu decisión" tone={pending.length ? "warn" : undefined} />
        <Tile icon="money" label="Saldo" value={formatEur(balance)} hint="Ingresos − vídeos aprobados" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="campaigns">Últimas campañas</SectionTitle>
          {campaigns.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {campaigns.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <Link href={`/app/artista/campanas/${c.id}`} className="flex items-center gap-3 py-3 hover:text-brand">
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${CAMPAIGN_STATUS[c.status].tone}`}>{CAMPAIGN_STATUS[c.status].label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="campaigns" title="Todavía no hay campañas" text="Cuando Viralizamos prepare la primera con vosotros, aparecerá aquí para que la aprobéis." />
          )}
        </Panel>
        <div className="space-y-3">
          <LinkRow href="/app/artista/campanas" icon="campaigns" title="Mis campañas" text="Todas, con su estado y sus creadores." />
          <LinkRow href="/app/artista/dinero" icon="money" title="Saldo y facturas" text="Movimientos con su motivo y facturas para descargar." />
          <LinkRow href="/app/artista/organizacion" icon="referrals" title="Datos y equipo" text="Quién entra al panel y datos de facturación." />
          <LinkRow href="/app/artista/cuenta" icon="user" title="Mi cuenta" text="Tu acceso personal." />
        </div>
      </div>
    </>
  );
}
