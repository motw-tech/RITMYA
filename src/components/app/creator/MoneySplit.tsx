import { split } from "@/lib/economics";
import { formatEur } from "@/lib/pricing";

/**
 * Reparto del dinero de un vídeo, con un ejemplo real. `view` decide qué se destaca:
 * "artist" (lo que paga), "creator" (lo que cobra) o "admin" (todo).
 */
export function MoneySplit({ priceCents, creatorPct, platformPct, view }: { priceCents: number; creatorPct: number; platformPct: number; view: "artist" | "creator" | "admin" }) {
  const sp = split(priceCents, creatorPct, platformPct);
  const steps = [
    { k: "price", label: "Precio del creador", value: sp.price_cents, note: "Lo que propone y se acuerda por vídeo", tone: "text-white" },
    ...(view !== "creator" ? [{ k: "total", label: "El artista paga", value: sp.artist_total_cents, note: "Sale de la bolsa al aprobar el vídeo", tone: "text-white" }] : []),
    ...(view !== "creator" ? [{ k: "artist", label: `Comisión de Viralizamos: ${platformPct} % de lo que paga el artista`, value: sp.artist_fee_cents, note: "El resto es el precio del creador", tone: "text-brand" }] : []),
    ...(view !== "artist" ? [{ k: "creatorfee", label: `− ${creatorPct} % comisión al creador`, value: sp.creator_fee_cents, note: "Lo cobra Viralizamos", tone: "text-brand" }] : []),
    { k: "net", label: "El creador recibe", value: sp.creator_net_cents, note: "A su saldo al aprobar el vídeo", tone: "text-ok" },
  ];
  return (
    <div className="rounded-xl border border-white/10 bg-white/[.03] p-4">
      <p className="mb-3 text-xs text-white/55">Ejemplo con un vídeo a <strong className="text-white">{formatEur(priceCents)}</strong>:</p>
      <ol className="space-y-2">
        {steps.map((st, i) => (
          <li key={st.k} className="flex items-center gap-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold">{i + 1}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold leading-tight">{st.label}</p>
              <p className="text-[11px] text-white/45">{st.note}</p>
            </div>
            <span className={`font-display text-lg font-extrabold ${st.tone}`}>{formatEur(st.value)}</span>
          </li>
        ))}
      </ol>
      {view === "admin" && <p className="mt-3 border-t border-white/10 pt-2 text-xs text-white/55">Viralizamos se queda {formatEur(sp.viralizamos_cents)} por vídeo ({platformPct} % + {creatorPct} %).</p>}
      {view === "artist" && <p className="mt-3 border-t border-white/10 pt-2 text-xs text-white/55">Lo que no se gasta de la bolsa se queda como saldo para otras campañas.</p>}
    </div>
  );
}
