import { Banner, EmptyState, Notice, Panel, SectionTitle, StatusPill, StepCards, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { getEarningBreakdown, referralBySource, totalByKind } from "@/lib/money";
import { formatMoney } from "@/lib/pricing";
import { referralLink } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { ShareLink } from "./ShareLink";
import { formatDateEs } from "@/lib/dates";

const pct = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " %";

export const metadata = { title: "Referidos" };

/** «su primer mes» con 1; «sus primeros 2 meses» con más. */
const months = (n: number, one: string, prefix: string) => (n === 1 ? one : `${prefix} ${n} meses`);

export default async function CreatorReferrals() {
  const s = await requireRole("creator");
  // Totales agregados en SQL, sin el tope de 500 movimientos (#auditoría I10).
  const [bundle, commissions, groups] = await Promise.all([getMyCreator(s.userId), getCommissions(), getEarningBreakdown(s.userId)]);
  const code = bundle?.creator.referral_code ?? "";
  // Los referidos se leen con la clave de servicio: la RLS no deja ver fichas ajenas, y aquí solo mostramos nombre y estado.
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("creators").select("user_id, display_name, review_status, review_note, referred_at").eq("referred_by", s.userId).order("referred_at", { ascending: false });
  // Si falla la lectura, lanza (error.tsx) en vez de decir «todavía no has invitado a nadie».
  if (error) {
    reportError("referidos: invitados", error, { userId: s.userId });
    throw new Error("No se han podido leer tus invitados.");
  }
  // Invitados que se dieron de baja (cuenta anonimizada, con la marca de removeCreatorAccount): siguen en la lista por
  // lo que ya te generaron, pero no cuentan como invitados.
  const referred = (rows ?? []).map((r) => ({ ...r, gone: r.review_status === "suspended" && r.review_note === "Cuenta dada de baja" }));
  const active = referred.filter((r) => !r.gone);
  const refTotal = totalByKind(groups, "referral");
  const bySource = referralBySource(groups);

  return (
    <>
      <Banner icon="referrals" title="Invita y" highlight="gana" subtitle={`Trae a otros creadores: ${pct(commissions.referral_first_pct)} de lo que ganen ${months(commissions.referral_first_months, "su primer mes", "sus primeros")} y ${pct(commissions.referral_lifetime_pct)} durante ${months(commissions.referral_followup_months, "el mes siguiente", "los")}${commissions.referral_followup_months === 1 ? "" : " siguientes"}.`} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="referrals" label="Creadores invitados" value={active.length} hint={`${active.filter((r) => r.review_status === "approved").length} aprobados`} />
        <Tile icon="money" label="Ganado con referidos" value={formatMoney(refTotal)} hint="Lo paga Ritmya, no tu invitado" tone="ok" />
        <Tile icon="sparkles" label="Por cada invitado" value={`${pct(commissions.referral_first_pct)} + ${pct(commissions.referral_lifetime_pct)}`} hint={`${months(commissions.referral_first_months, "1.er mes", "Primeros")} + ${months(commissions.referral_followup_months, "el siguiente", "los")}${commissions.referral_followup_months === 1 ? "" : " siguientes"}`} tone="brand" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="link">Tu enlace de invitación</SectionTitle>
            <p className="mb-4 text-sm text-white/60">Compártelo en tu bio, en tus stories o por WhatsApp. Quien se registre con él queda vinculado a ti.</p>
            {code ? <ShareLink link={referralLink(code)} code={code} /> : <p className="text-sm text-danger">No tienes código todavía. Escríbenos.</p>}
          </Panel>

          <Panel>
            <SectionTitle icon="referrals">Tus invitados</SectionTitle>
            {referred.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {referred.map((r) => (
                  <li key={r.user_id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{r.display_name || "Creador"}</p>
                      <p className="text-xs text-subtle">Se unió el {r.referred_at ? formatDateEs(r.referred_at) : "—"}</p>
                    </div>
                    {r.gone ? <span className="inline-flex items-center rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/70">Dado de baja</span> : <StatusPill status={r.review_status} />}
                    <span className="w-20 text-right font-semibold">{formatMoney(bySource.get(r.user_id) ?? 0)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon="referrals" title="Todavía no has invitado a nadie" text="Cada creador que traigas y haga campañas te genera ingresos sin hacer nada más." />
            )}
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="help">Cómo funciona</SectionTitle>
            <StepCards
              cols={2}
              steps={[
                { n: "1", title: "Comparte tu enlace", text: "Un creador se registra con él y lo aprobamos." },
                { n: "2", title: "Su primer mes", text: `Cobras el ${pct(commissions.referral_first_pct)} de lo que gane durante ${months(commissions.referral_first_months, "su primer mes", "sus primeros")} desde que se registra.` },
                { n: "3", title: "Después", text: `Cobras el ${pct(commissions.referral_lifetime_pct)} de lo que gane durante ${months(commissions.referral_followup_months, "el mes siguiente", "los")}${commissions.referral_followup_months === 1 ? "" : " siguientes"}. Ahí termina.` },
                { n: "4", title: "Un solo nivel", text: "Si tu invitado invita a otros, eso ya no te genera nada a ti.", tone: "ok" },
              ]}
            />
          </Panel>
          <Notice tone="info" title="Nunca sale del bolsillo de tu invitado">Tu comisión la paga Ritmya de su margen. Tu invitado cobra exactamente lo mismo que si hubiera entrado solo.</Notice>
        </div>
      </div>
    </>
  );
}
