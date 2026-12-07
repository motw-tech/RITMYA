import Link from "next/link";
import { Card } from "@/components/app/ui";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { formatDateTimeEs } from "@/lib/dates";
import { ResolveReferralOrphan } from "./ConciliacionForm";

type Issue = {
  type: string;
  payout_id?: string;
  earning_id?: string;
  video_id?: string;
  org_id?: string;
  campaign_id?: string;
  creator_id?: string;
  incident_id?: string;
  source_earning_id?: string;
  name?: string;
  kind?: string;
  status?: string;
  amount_cents?: number;
  earnings_cents?: number;
  charged_cents?: number;
  balance_cents?: number;
  credit_limit_cents?: number;
  budget_cents?: number;
  spent_cents?: number;
  publication_status?: string;
  order_ref?: string;
};

const TYPE: Record<string, string> = {
  payout_amount: "Cobro cuyo importe no coincide con sus movimientos",
  payout_paid_earnings: "Cobro pagado con movimientos sin marcar como pagados",
  earning_charge: "Movimiento cuyo cargo a la organización no cuadra",
  video_unpaid: "Vídeo que debería estar pagado y no lo está",
  org_negative: "Organización por debajo de su crédito",
  campaign_overspent: "Campaña que ha gastado más que su presupuesto",
  referral_orphan: "Comisión de referido viva de un movimiento cancelado",
  payment_incident: "Incidencia de la pasarela sin resolver",
};

const MAX = 100;
const link = "text-brand hover:underline";

/**
 * Admin → Cobros: la conciliación (reconciliation_report) con cada diferencia y su enlace al cobro, la organización,
 * la campaña o el creador. Es lo mismo que revisa la tarea diaria «conciliacion» (que avisa por correo).
 */
export async function Conciliacion({ canAdjust }: { canAdjust: boolean }) {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("reconciliation_report");
  if (error) {
    reportError("lectura: conciliación", error);
    return (
      <div id="conciliacion" className="mb-6">
        <Card title="Conciliación">
          <p role="alert" className="text-sm text-danger">No se ha podido calcular la conciliación ({error.message}). Recarga la página; si sigue fallando, revisa la base de datos.</p>
        </Card>
      </div>
    );
  }
  const r = data as { ok: boolean; issues: Issue[]; checked_at: string };
  const issues = (r.issues ?? []).slice(0, MAX);
  // Datos para enlazar cada diferencia (cobro → creador, movimiento/vídeo → creador y campaña, incidencia → organización).
  const payoutIds = issues.flatMap((i) => (i.payout_id ? [i.payout_id] : []));
  const earningIds = issues.flatMap((i) => (i.type === "earning_charge" && i.earning_id ? [i.earning_id] : []));
  const videoIds = issues.flatMap((i) => (i.video_id ? [i.video_id] : []));
  const incidentIds = issues.flatMap((i) => (i.incident_id ? [i.incident_id] : []));
  const [payouts, earnings, videos, incidents] = await Promise.all([
    payoutIds.length ? admin.from("payouts").select("id, creator_id").in("id", payoutIds) : Promise.resolve({ data: [] as { id: string; creator_id: string }[] }),
    earningIds.length ? admin.from("earnings").select("id, creator_id, campaign_id").in("id", earningIds) : Promise.resolve({ data: [] as { id: string; creator_id: string; campaign_id: string | null }[] }),
    videoIds.length ? admin.from("campaign_videos").select("id, creator_id, campaign_id, price_cents").in("id", videoIds) : Promise.resolve({ data: [] as { id: string; creator_id: string; campaign_id: string; price_cents: number | null }[] }),
    incidentIds.length ? admin.from("payment_incidents").select("id, org_id").in("id", incidentIds) : Promise.resolve({ data: [] as { id: string; org_id: string | null }[] }),
  ]);
  const payoutOf = new Map((payouts.data ?? []).map((p) => [p.id, p]));
  const earningOf = new Map((earnings.data ?? []).map((e) => [e.id, e]));
  const videoOf = new Map((videos.data ?? []).map((v) => [v.id, v]));
  const incidentOf = new Map((incidents.data ?? []).map((x) => [x.id, x]));

  const links = (i: Issue) => {
    const out: { href: string; label: string }[] = [];
    const creator = (id?: string | null) => id && out.push({ href: `/app/admin/creadores/${id}`, label: "creador" });
    const campaign = (id?: string | null) => id && out.push({ href: `/app/admin/campanas/${id}`, label: "campaña" });
    const org = (id?: string | null) => id && out.push({ href: `/app/admin/artistas/${id}`, label: "organización" });
    if (i.payout_id) {
      const p = payoutOf.get(i.payout_id);
      if (p) out.push({ href: `/app/admin/dinero?estado=todos&creador=${p.creator_id}`, label: "cobro" });
      out.push({ href: `/app/admin/actividad?tipo=payout&objeto=${i.payout_id}`, label: "historial" });
      creator(p?.creator_id);
    }
    if (i.type === "earning_charge" && i.earning_id) {
      const e = earningOf.get(i.earning_id);
      creator(e?.creator_id);
      campaign(e?.campaign_id);
    }
    if (i.video_id) {
      const v = videoOf.get(i.video_id);
      campaign(v?.campaign_id);
      creator(v?.creator_id);
    }
    if (i.type === "referral_orphan") creator(i.creator_id);
    if (i.org_id) org(i.org_id);
    if (i.campaign_id) campaign(i.campaign_id);
    if (i.incident_id) org(incidentOf.get(i.incident_id)?.org_id);
    return out;
  };

  const detail = (i: Issue) => {
    switch (i.type) {
      case "payout_amount":
        return `cobro de ${formatMoney(i.amount_cents ?? 0)}; sus movimientos suman ${formatMoney(i.earnings_cents ?? 0)}`;
      case "earning_charge":
        return `${i.kind === "bonus" ? "bonus" : "vídeo"} ${i.status === "cancelled" ? "cancelado" : `de ${formatMoney(i.amount_cents ?? 0)}`}; cargado al presupuesto ${formatMoney(i.charged_cents ?? 0)}`;
      case "video_unpaid": {
        const v = i.video_id ? videoOf.get(i.video_id) : undefined;
        return `publicación ${i.publication_status === "verified" ? "verificada" : "sin publicar"}${v?.price_cents ? ` · ${formatMoney(v.price_cents)}` : ""}`;
      }
      case "org_negative":
        return `${i.name ?? "organización"}: saldo ${formatMoney(i.balance_cents ?? 0)} neto para influencers con crédito de ${formatMoney(i.credit_limit_cents ?? 0)}`;
      case "campaign_overspent":
        return `${i.name ?? "campaña"}: gastado ${formatMoney(i.spent_cents ?? 0)} de ${formatMoney(i.budget_cents ?? 0)} (neto para influencers)`;
      case "referral_orphan":
        return `${formatMoney(i.amount_cents ?? 0)} (${i.status === "paid" ? "pagada" : i.status === "available" ? "disponible o en un cobro" : i.status ?? ""}): compénsala con un ajuste y márcala como resuelta`;
      case "payment_incident":
        return `${formatMoney(i.amount_cents ?? 0)} · pedido ${i.order_ref ?? "desconocido"}: resuélvela en «Incidencias de la pasarela»`;
      default:
        return "";
    }
  };

  const total = r.issues?.length ?? 0;
  return (
    <div id="conciliacion" className="mb-6">
      <Card title={total ? `Conciliación: ${total} diferencia${total > 1 ? "s" : ""}` : "Conciliación"}>
        <p className="mb-3 text-xs text-muted">Comprueba que cobros, movimientos, cargos a las organizaciones y presupuestos cuadran (lo mismo que la tarea diaria, que avisa por correo). Calculada el {formatDateTimeEs(r.checked_at)}.</p>
        {total ? (
          <ul className="divide-y divide-border text-sm">
            {issues.map((i, n) => (
              <li key={`${i.type}-${n}`} className="grid grid-cols-1 gap-2 py-2 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0">
                  <p className="font-semibold">{TYPE[i.type] ?? i.type}</p>
                  <p className="text-xs text-muted">
                    {detail(i)}
                    {links(i).map((l) => (
                      <span key={l.href}> · <Link href={l.href} className={link}>{l.label}</Link></span>
                    ))}
                  </p>
                </div>
                {i.type === "referral_orphan" && i.earning_id && (canAdjust ? <ResolveReferralOrphan id={i.earning_id} /> : <span className="text-xs text-muted">Solo puedes consultar</span>)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ok">Todo cuadra.</p>
        )}
        {total > issues.length && <p className="mt-2 text-xs text-muted">Se muestran {issues.length} de {total}.</p>}
      </Card>
    </div>
  );
}
