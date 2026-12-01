import { Banner, EmptyState, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { getMyOrg } from "@/lib/orgs";
import { toOrgGross } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { artistReferralLink } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/must";
import { chunk, fetchAll } from "@/lib/paginate";
import { formatDateEs } from "@/lib/dates";
import { ShareLink } from "@/app/app/creador/(panel)/referidos/ShareLink";

export const metadata = { title: "Invita y gana" };

const pct = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " %";
const MONTH_MS = 30.4375 * 86_400_000;
/** Meses desde una fecha (para el tramo actual de cada cuenta invitada). */
const monthsSince = (since: string) => (Date.now() - new Date(since).getTime()) / MONTH_MS;

/**
 * Referidos de artistas (12/11/2026, docs/referidos.md): con su enlace, cada cuenta de artista o sello que traiga le
 * deja en su saldo un % de lo que ingrese durante su primer año (10 / 5 / 2,5 % por tramos). Lo paga Ritmya.
 */
export default async function ArtistReferrals() {
  const s = await requireRole("artist");
  const [bundle, c] = await Promise.all([getMyOrg(s), getCommissions()]);
  if (!bundle) return <EmptyState icon="referrals" title="Sin organización" text="Tu cuenta no está en ninguna organización." />;
  const { org } = bundle;
  const admin = createAdminClient();
  // Con la clave de servicio: la RLS no deja ver otras organizaciones; aquí solo nombre, alta y lo que generó cada una.
  const [invited, credits] = await Promise.all([
    must(await admin.from("organizations").select("id, name, referred_at, created_at").eq("referred_by_org", org.id).order("referred_at", { ascending: false }), "cuentas invitadas") ?? [],
    // Todos los abonos (no solo los últimos): suman «Abonado a tu saldo» y lo de cada cuenta invitada.
    fetchAll((from, to) => admin.from("org_transactions").select("id, amount_cents, reason, created_at, referral_source, reversal_of").eq("org_id", org.id).eq("kind", "adjustment").not("referral_source", "is", null).order("created_at", { ascending: false }).order("id").range(from, to)),
  ]);
  const tiers = [
    { pct: c.referral_artist_pct_1, from: 0, to: c.referral_artist_months_1 },
    { pct: c.referral_artist_pct_2, from: c.referral_artist_months_1, to: c.referral_artist_months_2 },
    { pct: c.referral_artist_pct_3, from: c.referral_artist_months_2, to: c.referral_artist_months_3 },
  ].filter((t) => t.pct > 0 && t.to > t.from);
  const tierOf = (since: string) => {
    const m = monthsSince(since);
    return tiers.find((t) => m < t.to) ?? null;
  };
  // Lo abonado, como lo ve en su saldo (con su % de servicio dentro, como cualquier ajuste).
  const shown = (cents: number) => toOrgGross(cents, org.service_pct) ?? 0;
  const total = credits.reduce((a, t) => a + shown(t.amount_cents), 0);
  const byOrg = new Map<string, number>();
  if (credits.length) {
    const deposits = (await Promise.all(chunk(credits.map((t) => t.referral_source)).map(async (ids) => must(await admin.from("org_transactions").select("id, org_id").in("id", ids), "ingresos de invitadas") ?? []))).flat();
    const orgOf = new Map(deposits.map((d) => [d.id, d.org_id]));
    for (const t of credits) {
      const o = orgOf.get(t.referral_source as string);
      if (o) byOrg.set(o, (byOrg.get(o) ?? 0) + shown(t.amount_cents));
    }
  }
  const scheme = tiers.map((t) => `${pct(t.pct)} los meses ${t.from + 1}–${t.to}`).join(", ");

  return (
    <>
      <Banner icon="referrals" title="Invita y gana" subtitle={`Por cada artista o sello que traigas, te dejamos en tu saldo un % de lo que invierta en Ritmya durante su primer año: ${scheme}.`} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="referrals" label="Cuentas invitadas" value={invited.length} hint={`${invited.filter((o) => tierOf(o.referred_at ?? o.created_at)).length} generando ahora`} />
        <Tile icon="money" label="Abonado a tu saldo" value={formatMoney(total)} hint="Lo paga Ritmya, no quien invitas" tone="ok" />
        <Tile icon="sparkles" label="Por cada ingreso suyo" value={tiers.length ? pct(tiers[0].pct) : "—"} hint={scheme || "Sin referidos activos"} tone="brand" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="link">Tu enlace para artistas y sellos</SectionTitle>
            <p className="mb-4 text-sm text-muted">Quien se dé de alta como artista o sello con este enlace queda vinculado a {org.name} durante su primer año.</p>
            {org.referral_code ? <ShareLink link={artistReferralLink(org.referral_code)} code={org.referral_code} /> : <p className="text-sm text-danger">Tu organización aún no tiene enlace. Escríbenos.</p>}
          </Panel>

          <Panel>
            <SectionTitle icon="referrals">Cuentas que has traído</SectionTitle>
            {invited.length ? (
              <ul className="divide-y divide-border text-sm">
                {invited.map((o) => {
                  const t = tierOf(o.referred_at ?? o.created_at);
                  return (
                    <li key={o.id} className="flex items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{o.name}</p>
                        <p className="text-xs text-subtle">Desde el {formatDateEs(o.referred_at ?? o.created_at)} · {t ? `ahora ${pct(t.pct)} de sus ingresos (hasta el mes ${t.to})` : "ya no genera (pasó su primer año)"}</p>
                      </div>
                      <span className="w-24 text-right font-semibold">{formatMoney(byOrg.get(o.id) ?? 0)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState icon="referrals" title="Todavía no has traído a nadie" text="Comparte tu enlace con otros artistas, sellos o managers." />
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Notice tone="info" title="Cómo funciona">
            Cada vez que una cuenta que has traído añade saldo, te abonamos {tiers.length ? pct(tiers[0].pct) : "un %"} de ese ingreso en los primeros {tiers[0]?.to ?? 3} meses{tiers.length > 1 ? `, ${tiers.slice(1).map((t) => `${pct(t.pct)} hasta el mes ${t.to}`).join(" y ")}` : ""}. Lo ves en «Saldo y facturas» y sirve para tus campañas. Lo paga Ritmya: la otra cuenta paga lo mismo que si hubiera entrado sola.
          </Notice>
          {credits.length > 0 && (
            <Panel>
              <SectionTitle icon="money">Últimos abonos</SectionTitle>
              <ul className="divide-y divide-border text-sm">
                {credits.slice(0, 10).map((t) => (
                  <li key={t.id} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-foreground/80">{t.reason}</span>
                    <span className={`font-semibold ${t.amount_cents < 0 ? "text-danger" : "text-ok"}`}>{formatMoney(shown(t.amount_cents))}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
