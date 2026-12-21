"use client";
import { useId, useState } from "react";
import type { CreatorAccount } from "@/lib/database.types";
import { formatNumber } from "@/lib/pricing";
import { ENABLED_PLATFORMS, platformInfo, platformLabel, type ProductPlatform } from "@/lib/platforms";
import { finishAccountsStep, measureAccount, removeAccount, saveManualAccount } from "./actions";
import { StepError, type StepProps } from "./StepShared";
import { MinimumPanel } from "./MinimumPanel";
import type { CreatorMinimum } from "@/lib/creator/minimum";

/**
 * Paso 2: cuentas. Las redes salen de PLATFORMS (las mismas que Cuentas vinculadas, #109). Una cuenta medida
 * automáticamente queda vinculada (sin código en la bio desde el 09/11/2026).
 */
export function StepAccounts({ pending, error, run, go, accounts, setAccounts, scrapingEnabled, minimum }: StepProps & { accounts: CreatorAccount[]; setAccounts: (fn: (xs: CreatorAccount[]) => CreatorAccount[]) => void; scrapingEnabled: boolean; minimum: CreatorMinimum }) {
  const id = useId();
  const [platform, setPlatform] = useState<ProductPlatform>("tiktok");
  const [handle, setHandle] = useState("");
  // Sin cifras a mano (11/11/2026): la cuenta se lee siempre con Apify. Solo sin Apify configurado (desarrollo local)
  // se escriben las cifras.
  const manual = !scrapingEnabled;
  const [followers, setFollowers] = useState("");
  const [medianViews, setMedianViews] = useState("");
  const [warning, setWarning] = useState<string | null>(null);

  const add = () =>
    run(async () => {
      setWarning(null);
      const r = manual
        ? await saveManualAccount({ platform, handle, followers: followers ? Number(followers) : null, median_views: medianViews ? Number(medianViews) : null })
        : await measureAccount({ platform, handle });
      if (r.ok && r.data) {
        const acc = r.data.account;
        setAccounts((xs) => [...xs.filter((x) => x.platform !== acc.platform), acc]);
        const w = (r.data as { warning?: string }).warning;
        if (w) setWarning(w);
        setHandle("");
        setFollowers("");
        setMedianViews("");
      }
      return r;
    });

  return (
    <div className="space-y-5 @3xl:space-y-6">
      <div>
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">Tu cuenta de TikTok</h1>
        <p className="au-muted mt-1 text-sm text-white/65">{scrapingEnabled ? "Escribe tu usuario: leemos las views públicas de tus vídeos con canción de los últimos 30 días para calcular tu rango de precio por vídeo." : "Introduce tu usuario y tus cifras aproximadas; las comprobaremos antes de aprobar tu perfil."}</p>
      </div>

      {/* Web ancha: cuentas y formulario a la izquierda, el mínimo para entrar a la derecha. En la app, en columna. */}
      <div className="grid gap-5 @3xl:grid-cols-2 @3xl:items-start">
        {accounts.length > 0 && (
          <ul className="au-panel au-divide divide-y divide-white/10 rounded-lg border border-white/10 @3xl:col-start-1" aria-label="Cuentas añadidas">
            {accounts.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium [overflow-wrap:anywhere]">{platformLabel(a.platform)} · @{a.handle}</p>
                  <p className="au-muted text-xs text-dim">
                    {formatNumber(a.followers)} seguidores · media {formatNumber(a.median_views_30d)} views{a.videos_30d != null ? ` · ${a.videos_30d} vídeos en 30 días` : ""} · {a.verified ? "medida automáticamente" : a.measured_at && a.raw ? "medida, con pocos vídeos" : "cifras declaradas"}
                  </p>
                </div>
                <button type="button" className="vz-text-btn shrink-0 text-xs text-dim hover:text-[#ff8a73]" disabled={pending} onClick={() => run(() => removeAccount(a.id), () => setAccounts((xs) => xs.filter((x) => x.id !== a.id)))} aria-label={`Quitar ${platformLabel(a.platform)} @${a.handle}`}>
                  Quitar
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="@3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1">
          <MinimumPanel accounts={accounts} minimum={minimum} run={run} pending={pending} scrapingEnabled={scrapingEnabled} onMeasured={(acc) => setAccounts((xs) => [...xs.filter((x) => x.platform !== acc.platform), acc])} />
        </div>

        <div className="au-card rounded-lg border border-dashed border-white/20 p-4 @3xl:col-start-1">
          <p className="au-card-title mb-3 hidden @3xl:block">Añade tu cuenta</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[140px_minmax(0,1fr)]">
            <div>
              <label htmlFor={`${id}-platform`} className="sr-only">Red social</label>
              <select id={`${id}-platform`} className="vz-auth-input" value={platform} onChange={(e) => setPlatform(e.target.value as ProductPlatform)}>
                {ENABLED_PLATFORMS.map((p) => (<option key={p.value} value={p.value}>{p.label}</option>))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-handle`} className="sr-only">Tu usuario o el enlace a tu perfil de {platformLabel(platform)}</label>
              <input id={`${id}-handle`} className="vz-auth-input" placeholder={platformInfo(platform)?.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="off" />
            </div>
          </div>
          {manual && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-followers`}>Seguidores</label>
                <input id={`${id}-followers`} className="vz-auth-input" inputMode="numeric" value={followers} onChange={(e) => setFollowers(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="12000" />
              </div>
              <div>
                <label className="au-label mb-1.5 block text-sm font-semibold" htmlFor={`${id}-views`}>Views habituales por vídeo</label>
                <input id={`${id}-views`} className="vz-auth-input" inputMode="numeric" value={medianViews} onChange={(e) => setMedianViews(e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder="18000" aria-describedby={`${id}-views-help`} />
                <p id={`${id}-views-help`} className="au-muted mt-1 text-xs text-dim">Lo normal, no tu mejor vídeo. Con las cifras escritas a mano tu rango es orientativo: lo confirmamos cuando midamos tu cuenta vinculada.</p>
              </div>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="vz-auth-btn !w-auto px-5" disabled={pending || handle.trim().length < 1} onClick={add}>
              {pending ? (manual ? "Guardando…" : "Leyendo perfil… (hasta 1 min y medio)") : manual ? "Añadir cuenta" : "Leer y añadir"}
            </button>
          </div>
          {warning && <p role="status" className="mt-2 text-xs text-warn">{warning}</p>}
        </div>
      </div>

      <StepError error={error} />
      <div className="flex gap-2 @3xl:justify-end">
        <button type="button" className="au-back rounded-lg px-4 py-2 text-sm font-semibold text-white/70 hover:text-white" onClick={() => go(1)}>Atrás</button>
        <button type="button" className="vz-auth-primary !w-auto px-6 @3xl:min-w-48" disabled={pending || accounts.length === 0} onClick={() => run(finishAccountsStep, () => go(3))}>
          Continuar
        </button>
      </div>
    </div>
  );
}
