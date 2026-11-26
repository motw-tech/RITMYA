"use client";
import type { CreatorAccount } from "@/lib/database.types";
import { creatorMinimumStatus, minimumMessage, type CreatorMinimum } from "@/lib/creator/minimum";
import { formatNumber } from "@/lib/pricing";
import { measureAccount } from "./actions";
import type { StepProps } from "./StepShared";

/**
 * Mínimo para entrar (TikTok): cuánto tiene el creador, cuánto pide la plataforma y qué le falta. Sin TikTok se le
 * pide añadirlo; sin cifras leídas es una espera (no un rechazo) con «Volver a medir». La misma regla la comprueba el
 * servidor al enviar el perfil (creator_minimum_status).
 */
export function MinimumPanel({ accounts, minimum, run, pending, scrapingEnabled, onMeasured }: Pick<StepProps, "run" | "pending"> & { accounts: CreatorAccount[]; minimum: CreatorMinimum; scrapingEnabled: boolean; onMeasured: (a: CreatorAccount) => void }) {
  const r = creatorMinimumStatus(accounts, minimum);
  const m = minimumMessage(r);
  const tone = r.status === "ok" ? "border-ok/40 bg-ok/10" : r.status === "below" ? "border-warn/40 bg-warn/10" : "au-soft border-white/15 bg-white/5";
  const remeasure = r.handle && r.status !== "ok" && scrapingEnabled
    ? () =>
        run(async () => {
          const res = await measureAccount({ platform: "tiktok", handle: r.handle ?? "" });
          if (res.ok && res.data) onMeasured(res.data.account);
          return res;
        })
    : null;
  return (
    <section className={`au-minimum rounded-lg border p-4 text-sm ${tone}`} aria-labelledby="minimum-title" role="status">
      <h2 id="minimum-title" className="font-semibold">{m.title}</h2>
      <p className="au-muted mt-1 text-xs text-white/75">{m.text}</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="au-muted text-dim">Seguidores en TikTok</dt>
          <dd className="au-fg text-white">
            {r.followers != null ? formatNumber(r.followers) : "—"} <span className="text-dim">/ {formatNumber(minimum.min_followers)}</span>
          </dd>
        </div>
        <div>
          <dt className="au-muted text-dim">Mediana de views (30 días)</dt>
          <dd className="au-fg text-white">
            {r.medianViews != null ? formatNumber(r.medianViews) : "—"} <span className="text-dim">/ {formatNumber(minimum.min_avg_views)}</span>
          </dd>
        </div>
      </dl>
      {remeasure && (
        <button type="button" className="au-link vz-text-btn mt-3 text-xs text-subtle underline" disabled={pending} onClick={remeasure}>
          {pending ? "Leyendo perfil… (hasta 1 min y medio)" : `Volver a medir @${r.handle}`}
        </button>
      )}
    </section>
  );
}
