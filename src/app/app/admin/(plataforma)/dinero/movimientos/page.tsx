import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { mustCount } from "@/lib/must";
import { creatorNames } from "@/lib/admin-data";
import { adminEarningKindLabel } from "@/lib/admin-labels";
import { earningStatusText } from "@/lib/money";
import { z } from "@/lib/validation";
import type { EarningKind, EarningStatus } from "@/lib/database.types";
import { EarningStatusButtons } from "../AdminMoneyForms";
import { formatDateEs, madridDayEndIso, madridDayStartIso } from "@/lib/dates";

const filters = z.object({
  creador: z.string().uuid().optional().catch(undefined),
  tipo: z.enum(["video", "bonus", "referral", "adjustment"]).optional().catch(undefined),
  estado: z.enum(["pending", "available", "paid", "cancelled"]).optional().catch(undefined),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().catch(undefined),
  pagina: z.string().optional(),
});

/** Todos los movimientos de creadores, con filtros (creador, tipo, estado, fechas) y paginación (#184, #188). */
export default async function MovementsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  // Cambiar el estado de un movimiento exige «Mover dinero»: sin él se ve la lista, pero no los botones.
  const canAdjust = hasPermission(s.profile, "money.adjust");
  const f = filters.parse(await searchParams);
  const { page, from, to, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  let q = admin.from("earnings").select("*", { count: "exact" }).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to);
  if (f.creador) q = q.eq("creator_id", f.creador);
  if (f.tipo) q = q.eq("kind", f.tipo as EarningKind);
  if (f.estado) q = q.eq("status", f.estado as EarningStatus);
  // «Desde» posterior a «Hasta»: no hay ningún día en el rango; se dice en lugar de enseñar una lista vacía sin motivo.
  const badRange = !!f.desde && !!f.hasta && f.desde > f.hasta;
  if (f.desde) q = q.gte("created_at", madridDayStartIso(f.desde)); // días en hora de Madrid (#323)
  if (f.hasta) q = q.lt("created_at", madridDayEndIso(f.hasta));
  const params = { creador: f.creador, tipo: f.tipo, estado: f.estado, desde: f.desde, hasta: f.hasta };
  const res = badRange ? { data: [], error: null, count: 0 } : await q;
  // Página más allá de la última (filtros cambiados, enlace viejo): a la última con resultados.
  redirectPastEnd(res, { page, size, base: "/app/admin/dinero/movimientos", params });
  const { rows: earnings, count } = mustCount(res, "movimientos");
  const names = await creatorNames([...earnings.flatMap((e) => [e.creator_id, e.source_creator_id ?? ""]), f.creador ?? ""]);

  return (
    <>
      <PageTitle title="Movimientos de creadores" intro="Los de vídeo se crean al aprobar vídeos de campaña; los bonus y ajustes, desde Cobros y movimientos o desde la ficha de cada creador. Las comisiones de referido se generan solas." actions={<Link href="/app/admin/dinero" className="btn-ghost">← Cobros</Link>} />
      <Card className="mb-4">
        <form className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-label="Filtros">
          {f.creador && <input type="hidden" name="creador" value={f.creador} />}
          <div>
            <span className="label">Creador</span>
            <p className="py-2 text-sm">{f.creador ? <>{names.get(f.creador) ?? "—"} <Link href="/app/admin/dinero/movimientos" className="text-xs text-brand hover:underline">(todos)</Link></> : "Todos"}</p>
          </div>
          <div>
            <label className="label" htmlFor="m-tipo">Tipo</label>
            <select id="m-tipo" name="tipo" className="input" defaultValue={f.tipo ?? ""}>
              <option value="">Todos</option>
              <option value="video">Vídeo aprobado</option>
              <option value="bonus">Premios y bonus por vídeo</option>
              <option value="referral">Referido</option>
              <option value="adjustment">Ajuste</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="m-estado">Estado</label>
            <select id="m-estado" name="estado" className="input" defaultValue={f.estado ?? ""}>
              <option value="">Todos</option>
              <option value="pending">Pendiente</option>
              <option value="available">Disponible</option>
              <option value="paid">Pagado</option>
              <option value="cancelled">Cancelado</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="m-desde">Desde</label>
            <input id="m-desde" name="desde" type="date" className="input" defaultValue={f.desde ?? ""} />
          </div>
          <div>
            <label className="label" htmlFor="m-hasta">Hasta</label>
            <input id="m-hasta" name="hasta" type="date" className="input" defaultValue={f.hasta ?? ""} />
          </div>
          <div className="self-end"><button className="btn-primary w-full">Filtrar</button></div>
        </form>
      </Card>
      <Card>
        {badRange && <p role="alert" className="mb-3 text-sm text-danger">La fecha «Desde» es posterior a «Hasta»: cambia el rango.</p>}
        {earnings.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="text-left text-muted"><tr><th className="py-1">Fecha</th><th>Creador</th><th>Tipo</th><th>Campaña / sound / motivo</th><th>Estado</th><th className="text-right">Importe</th><th></th></tr></thead>
              <tbody className="divide-y divide-border">
                {earnings.map((e) => (
                  <tr key={e.id}>
                    <td className="py-1.5">{formatDateEs(e.created_at)}</td>
                    <td><Link href={`/app/admin/creadores/${e.creator_id}`} className="text-brand hover:underline">{names.get(e.creator_id) ?? e.creator_id.slice(0, 8)}</Link></td>
                    <td>{adminEarningKindLabel(e)}{e.kind === "referral" && e.source_creator_id ? ` (de ${names.get(e.source_creator_id) ?? "—"})` : ""}{e.cost_bearer === "org" ? " · cargado a la organización" : e.cost_bearer === "viralizamos" && e.kind === "bonus" ? " · coste Ritmya" : ""}</td>
                    {/* El motivo se ve siempre, también en bonus y ajustes ligados a una campaña o a un sound. */}
                    <td className="text-muted">{[e.campaign_name, e.sound, e.description].filter(Boolean).join(" · ") || "—"}</td>
                    <td>{earningStatusText(e)}</td>
                    <td className="text-right font-medium">{formatMoney(e.amount_cents)}</td>
                    <td className="text-right">{canAdjust && <EarningStatusButtons id={e.id} status={e.status} locked={!!e.payout_id} linkedToVideo={!!e.video_id} amountLabel={formatMoney(e.amount_cents)} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !badRange && <p className="text-sm text-muted">No hay movimientos con estos filtros.</p>
        )}
        <Pagination base="/app/admin/dinero/movimientos" params={params} page={page} size={size} total={count} shown={earnings.length} label="movimientos" />
      </Card>
    </>
  );
}
