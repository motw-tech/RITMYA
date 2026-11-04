import { Banner, EmptyState, Notice, Panel, SectionTitle, StatusPill, StepCards, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { getMyEarnings } from "@/lib/money";
import { formatEur } from "@/lib/pricing";
import { referralLink } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { ShareLink } from "./ShareLink";
import { formatDateEs } from "@/lib/dates";

const pct = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " %";

export const metadata = { title: "Referidos" };

export default async function CreatorReferrals() {
  const s = await requireRole("creator");
  const [bundle, commissions, money] = await Promise.all([getMyCreator(s.userId), getCommissions(), getMyEarnings(s.userId)]);
  const code = bundle?.creator.referral_code ?? "";
  // Los referidos se leen con la clave de servicio: la RLS no deja ver fichas ajenas, y aquí solo mostramos nombre y estado.
  const admin = createAdminClient();
  const { data: referred } = await admin.from("creators").select("user_id, display_name, review_status, referred_at").eq("referred_by", s.userId).order("referred_at", { ascending: false });
  const refEarnings = money.earnings.filter((e) => e.kind === "referral" && e.status !== "cancelled");
  const refTotal = refEarnings.reduce((a, e) => a + e.amount_cents, 0);
  const bySource = new Map<string, number>();
  for (const e of refEarnings) if (e.source_creator_id) bySource.set(e.source_creator_id, (bySource.get(e.source_creator_id) ?? 0) + e.amount_cents);

  return (
    <>
      <Banner icon="referrals" title="Invita y" highlight="gana" subtitle={`Trae a otros creadores: ${pct(commissions.referral_first_pct)} de su primera campaña y ${pct(commissions.referral_lifetime_pct)} de todas las siguientes, para siempre.`} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="referrals" label="Creadores invitados" value={referred?.length ?? 0} hint={`${referred?.filter((r) => r.review_status === "approved").length ?? 0} aprobados`} />
        <Tile icon="money" label="Ganado con referidos" value={formatEur(refTotal)} hint="Lo paga Viralizamos, no tu invitado" tone="ok" />
        <Tile icon="sparkles" label="Por cada invitado" value={`${pct(commissions.referral_first_pct)} + ${pct(commissions.referral_lifetime_pct)}`} hint="Primera campaña + de por vida" tone="brand" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="link">Tu enlace de invitación</SectionTitle>
            <p className="mb-4 text-sm text-white/60">Compártelo en tu bio, en tus stories o por WhatsApp. Quien se registre con él queda vinculado a ti.</p>
            {code ? <ShareLink link={referralLink(code)} code={code} /> : <p className="text-sm text-danger">No tienes código todavía. Escríbenos.</p>}
          </Panel>

          <Panel>
            <SectionTitle icon="referrals">Tus invitados</SectionTitle>
            {referred?.length ? (
              <ul className="divide-y divide-white/10 text-sm">
                {referred.map((r) => (
                  <li key={r.user_id} className="flex items-center gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{r.display_name || "Creador"}</p>
                      <p className="text-xs text-subtle">Se unió el {r.referred_at ? formatDateEs(r.referred_at) : "—"}</p>
                    </div>
                    <StatusPill status={r.review_status} />
                    <span className="w-20 text-right font-semibold">{formatEur(bySource.get(r.user_id) ?? 0)}</span>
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
                { n: "2", title: "Hace su primera campaña", text: `Cobras el ${pct(commissions.referral_first_pct)} de lo que gane en ella.` },
                { n: "3", title: "Sigue haciendo campañas", text: `Cobras el ${pct(commissions.referral_lifetime_pct)} de todas las demás, de por vida.` },
                { n: "4", title: "Un solo nivel", text: "Si tu invitado invita a otros, eso ya no te genera nada a ti.", tone: "ok" },
              ]}
            />
          </Panel>
          <Notice tone="info" title="Nunca sale del bolsillo de tu invitado">Tu comisión la paga Viralizamos de su margen. Tu invitado cobra exactamente lo mismo que si hubiera entrado solo.</Notice>
        </div>
      </div>
    </>
  );
}
