import { PageTitle, statusText } from "@/components/app/creator/ui";
import { AppShare } from "./AppShare";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";
import { getMyCreator } from "@/lib/creators";
import { getEarningBreakdown, referralBySource, totalByKind } from "@/lib/money";
import { formatMoney } from "@/lib/pricing";
import { referralLink } from "@/lib/referrals";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";

const pct = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " %";

export const metadata = { title: "Invita y gana" };

/** «sus 3 primeras campañas» o «todas sus campañas» (0 = sin límite). */
const campaigns = (n: number) => (n > 0 ? `${n === 1 ? "su primera campaña" : `sus ${n} primeras campañas`}` : "todas sus campañas");

export default async function CreatorReferrals() {
  const s = await requireRole("creator");
  // Totales agregados en SQL, sin el tope de 500 movimientos (#auditoría I10).
  const [bundle, commissions, groups] = await Promise.all([getMyCreator(s.userId), getCommissions(), getEarningBreakdown(s.userId)]);
  const code = bundle?.creator.referral_code ?? "";
  // Los referidos se leen con la clave de servicio: la RLS no deja ver fichas ajenas, y aquí solo mostramos nombre y estado.
  const admin = createAdminClient();
  const { data: rows, error } = await admin.from("creators").select("user_id, display_name, review_status, review_note, referred_at, created_at").eq("referred_by", s.userId).order("referred_at", { ascending: false });
  // Si falla la lectura, lanza (error.tsx) en vez de decir «todavía no has invitado a nadie».
  if (error) {
    reportError("referidos: invitados", error, { userId: s.userId });
    throw new Error("No se han podido leer tus invitados.");
  }
  // Invitados que se dieron de baja (cuenta anonimizada, con la marca de removeCreatorAccount): siguen en la lista y en el
  // contador, como en la comisión (create_referral_commission cuenta a todos los de referred_by para el tramo del 5 %); antes el
  // contador los quitaba y decía «Invitados 0» con uno en la lista (pruebas del 01/12/2026).
  const referred = (rows ?? []).map((r) => ({ ...r, gone: r.review_status === "suspended" && r.review_note === "Cuenta dada de baja" }));
  // Puesto de cada invitado por fecha de alta (el mismo orden que usa la comisión): 1–5 al primer %, 6+ al segundo.
  // Como la función de la comisión: (coalesce(referred_at, created_at), user_id). Las fechas, a milisegundos (el texto
  // de PostgREST puede llevar distintos decimales).
  const since = (r: { referred_at: string | null; created_at: string }) => new Date(r.referred_at ?? r.created_at).getTime();
  const rank = new Map([...referred].sort((a, b) => since(a) - since(b) || (a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0)).map((r, i) => [r.user_id, i + 1]));
  const refTotal = totalByKind(groups, "referral");
  const bySource = referralBySource(groups);

  // Web y app (diseño del 19/11/2026; web desde el 26/11/2026): el % que gana, cuánto le falta para el siguiente tramo,
  // sus cifras y el enlace. En la web, el enlace en una columna a la derecha.
  // Con 5 invitados (referral_creator_first_n) ya sube: el 6.º y siguientes cuentan al % alto (referidos_nuevos.sql). La
  // barra va de 0 a 5; antes iba a 6 y desaparecía en el 5 sin llegar al final (auditoría de Joan, 05/12/2026).
  const n = referred.length;
  const firstN = commissions.referral_creator_first_n;
  const goal = firstN + 1;
  const top = n >= firstN;
  const nowPct = top ? commissions.referral_creator_top_pct : commissions.referral_creator_pct;
  return (
    <>
      <PageTitle title="Invita y gana" />
      <div className="flex flex-col gap-3 md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,330px)] md:items-start md:gap-5">
        <div className="contents md:block md:space-y-3">
          <div className="vz-app-dark px-5 py-5 md:px-7 md:py-6">
            <p className="flex items-baseline gap-2"><span className="text-[44px] font-extrabold leading-none tracking-tight text-brand md:text-[56px]">{pct(nowPct)}</span><span className="text-sm text-white/80 md:text-[15px]">de lo que cobren</span></p>
            <p className="mt-3 text-sm text-white/80 md:text-[15px]">
              {top
                ? `Tus nuevos invitados ya cuentan al ${pct(commissions.referral_creator_top_pct)}${commissions.referral_creator_top_campaigns > 0 ? ` en ${campaigns(commissions.referral_creator_top_campaigns)}` : ""}.`
                : `En ${campaigns(commissions.referral_creator_campaigns)}. Desde tu ${goal}.º invitado, ${pct(commissions.referral_creator_top_pct)}.`}
            </p>
            {!top && (
              <>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden="true"><div className="h-full rounded-full bg-brand" style={{ width: `${firstN > 0 ? Math.min(100, (n / firstN) * 100) : 100}%` }} /></div>
                <p className="mt-2 text-xs text-white/75">{n} de {firstN} invitados para subir al {pct(commissions.referral_creator_top_pct)}</p>
              </>
            )}
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-brand">Oferta por tiempo limitado</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="vz-app-card px-4 py-3"><p className="text-sm text-muted">Invitados</p><p className="text-2xl font-extrabold tabular-nums">{n}</p></div>
            <div className="vz-app-card px-4 py-3"><p className="text-sm text-muted">Ganado</p><p className="text-2xl font-extrabold tabular-nums">{formatMoney(refTotal)}</p></div>
          </div>
          {referred.length > 0 && (
            <div className="order-2 md:order-none">
              <h2 className="vz-app-h2 mb-3 mt-4 md:mt-6">Tus invitados</h2>
              <ul className="vz-app-list">
                {referred.map((r) => (
                  <li key={r.user_id} className="vz-app-row">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{r.display_name || "Creador"}</span>
                      <span className="block text-xs font-normal text-muted">{r.gone ? "Dado de baja" : (statusText[r.review_status] ?? r.review_status)} · {pct((rank.get(r.user_id) ?? 0) > commissions.referral_creator_first_n ? commissions.referral_creator_top_pct : commissions.referral_creator_pct)}</span>
                    </span>
                    <span className="font-extrabold tabular-nums">{formatMoney(bySource.get(r.user_id) ?? 0)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div className="order-1 md:order-none">
          <section className="md:rounded-[var(--radius-card)] md:border md:border-border md:bg-surface md:p-5" aria-labelledby="tu-enlace">
            <h2 id="tu-enlace" className="vz-web-only mb-3 text-lg font-extrabold">Tu enlace</h2>
            {code ? <AppShare link={referralLink(code)} code={code} /> : <p className="text-sm text-danger">No tienes código todavía. Escríbenos desde Ayuda.</p>}
          </section>
        </div>
        <p className="order-3 px-1 text-center text-xs text-muted md:col-span-2 md:text-left">Tu comisión la paga Ritmya: tu invitado cobra lo mismo que si hubiera entrado solo.</p>
      </div>
    </>
  );
}
