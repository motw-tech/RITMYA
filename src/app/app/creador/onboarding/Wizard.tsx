"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CreatorAccount, Platform } from "@/lib/database.types";
import { AUDIENCE_COUNTRIES, audienceFactor, creatorPriceBounds, formatEur, formatNumber, suggestedPriceCents, type PricingParams } from "@/lib/pricing";
import { finishAccountsStep, measureAccount, removeAccount, saveBasics, saveManualAccount, saveNiche, savePrice } from "./actions";

const NICHES = [
  ["lipsync", "Lipsync"], ["trends", "Trends"], ["baile", "Bailes"], ["humor", "Humor"], ["pareja", "Pareja y familia"], ["lifestyle", "Lifestyle / vlog"],
  ["deporte", "Deporte y fitness"], ["moda", "Moda y belleza"], ["gaming", "Gaming"], ["viajes", "Viajes"], ["comida", "Comida"], ["otros", "Otros"],
] as const;
const LANGS = [["es", "Español"], ["ca", "Catalán"], ["en", "Inglés"], ["pt", "Portugués"]] as const;
const COUNTRIES = [["ES", "España"], ["MX", "México"], ["AR", "Argentina"], ["CO", "Colombia"], ["CL", "Chile"], ["PE", "Perú"], ["US", "Estados Unidos"], ["PT", "Portugal"], ["IT", "Italia"], ["FR", "Francia"], ["OT", "Otro"]] as const;
const PLATFORMS: { value: Platform; label: string; placeholder: string }[] = [
  { value: "tiktok", label: "TikTok", placeholder: "@usuario o enlace al perfil" },
  { value: "instagram", label: "Instagram", placeholder: "@usuario o enlace al perfil" },
  { value: "youtube", label: "YouTube", placeholder: "@canal o enlace al canal" },
];

interface CreatorInput {
  display_name: string;
  country: string;
  niches: string[];
  content_language: string;
  accepts_ugc: boolean;
  audience_country: string;
  suggested_price_cents: number | null;
  price_cents: number | null;
  metrics_verified: boolean;
}

export function Wizard({ initialStep, creator, accounts: initialAccounts, params, scrapingEnabled }: { initialStep: number; creator: CreatorInput; accounts: CreatorAccount[]; params: PricingParams; scrapingEnabled: boolean }) {
  const router = useRouter();
  const [step, setStep] = useState(initialStep);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  // Paso 1
  const [name, setName] = useState(creator.display_name);
  const [country, setCountry] = useState(creator.country);
  // Paso 2
  const [accounts, setAccounts] = useState<CreatorAccount[]>(initialAccounts);
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const [handle, setHandle] = useState("");
  const [manual, setManual] = useState(!scrapingEnabled);
  const [followers, setFollowers] = useState("");
  const [medianViews, setMedianViews] = useState("");
  const [suggested, setSuggested] = useState<number | null>(creator.suggested_price_cents);
  // Paso 3
  const [niches, setNiches] = useState<string[]>(creator.niches);
  const [lang, setLang] = useState(creator.content_language);
  const [audience, setAudience] = useState(creator.audience_country || "ES");
  // Paso 4
  const [price, setPrice] = useState<number>(creator.price_cents ? creator.price_cents / 100 : suggested ? suggested / 100 : 50);

  const go = (n: number) => {
    setError(null);
    setStep(n);
  };

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, then?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (!r.ok) setError(r.error ?? "Error");
      else then?.();
    });

  // Sugerido en vivo según la audiencia elegida (misma fórmula que el servidor).
  const mainAccount = [...accounts].sort((x, y) => (y.median_views_30d ?? 0) - (x.median_views_30d ?? 0))[0];
  const views30 = mainAccount?.median_views_30d ?? 0;
  const factor = audienceFactor(audience, params);
  const liveSuggested = views30 > 0 ? suggestedPriceCents(views30, true, params, factor) : suggested;
  const bounds = liveSuggested ? creatorPriceBounds(liveSuggested, params) : null;
  const clamp = (v: number) => (bounds ? Math.min(bounds.maxCents / 100, Math.max(bounds.minCents / 100, v)) : v);

  return (
    <div className="vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8">
      <ol className="mb-7 flex items-center gap-2 text-xs">
        {["Tú", "Cuentas", "Nicho", "Precio"].map((t, i) => (
          <li key={t} className={`flex items-center gap-2 ${i + 1 === step ? "text-brand" : "text-white/50"}`}>
            <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold ${i + 1 <= step ? "border-brand bg-brand text-white" : "border-white/20"}`}>{i + 1}</span>
            <span className="hidden sm:inline">{t}</span>
            {i < 3 && <span className="mx-1 h-px w-6 bg-white/15" />}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Cuéntanos quién eres</h1>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="name">Nombre con el que te verán los artistas</label>
            <input id="name" className="vz-auth-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="country">País</label>
            <select id="country" className="vz-auth-input" value={country} onChange={(e) => setCountry(e.target.value)}>
              {COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
          </div>
          {error && <p className="text-sm text-[#ff8a73]">{error}</p>}
          <button className="vz-auth-primary !w-auto px-6" disabled={pending} onClick={() => run(() => saveBasics({ display_name: name, country }), () => go(2))}>
            {pending ? "Guardando…" : "Continuar"}
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Conecta tus cuentas</h1>
            <p className="mt-1 text-sm text-white/60">{scrapingEnabled ? "Leemos las views públicas de tus vídeos de los últimos 30 días para sugerirte un precio." : "Introduce tu usuario y tus cifras aproximadas; las verificaremos antes de aprobar tu perfil."}</p>
          </div>

          {accounts.length > 0 && (
            <ul className="divide-y divide-white/10 rounded-lg border border-white/10">
              {accounts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div>
                    <p className="font-medium">{PLATFORMS.find((p) => p.value === a.platform)?.label} · @{a.handle}</p>
                    <p className="text-xs text-white/50">
                      {formatNumber(a.followers)} seguidores · mediana {formatNumber(a.median_views_30d)} views{a.videos_30d != null ? ` · ${a.videos_30d} vídeos en 30 días` : ""} · {a.verified ? "verificado" : "sin verificar"}
                    </p>
                  </div>
                  <button className="text-xs text-white/50 hover:text-[#ff8a73]" disabled={pending} onClick={() => run(() => removeAccount(a.id), () => setAccounts((xs) => xs.filter((x) => x.id !== a.id)))}>
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
          )}

          <div className="rounded-lg border border-dashed border-white/20 p-4">
            <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
              <select className="vz-auth-input" value={platform} onChange={(e) => setPlatform(e.target.value as Platform)}>
                {PLATFORMS.map((p) => (<option key={p.value} value={p.value}>{p.label}</option>))}
              </select>
              <input className="vz-auth-input" placeholder={PLATFORMS.find((p) => p.value === platform)?.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} />
            </div>
            {manual && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-semibold">Seguidores</label>
                  <input className="vz-auth-input" inputMode="numeric" value={followers} onChange={(e) => setFollowers(e.target.value.replace(/\D/g, ""))} placeholder="12000" />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold">Views habituales por vídeo</label>
                  <input className="vz-auth-input" inputMode="numeric" value={medianViews} onChange={(e) => setMedianViews(e.target.value.replace(/\D/g, ""))} placeholder="18000" />
                  <p className="mt-1 text-xs text-white/40">Lo normal, no tu mejor vídeo.</p>
                </div>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button
                className="vz-auth-btn !w-auto px-5"
                disabled={pending || handle.trim().length < 2}
                onClick={() =>
                  run(
                    async () => {
                      const r = manual
                        ? await saveManualAccount({ platform, handle, followers: followers ? Number(followers) : null, median_views: medianViews ? Number(medianViews) : null })
                        : await measureAccount({ platform, handle });
                      if (r.ok && r.data) {
                        setAccounts((xs) => [...xs.filter((x) => x.platform !== platform), r.data!.account]);
                        setSuggested(r.data.suggested);
                        if (r.data.suggested) setPrice(r.data.suggested / 100);
                        setHandle("");
                        setFollowers("");
                        setMedianViews("");
                      }
                      return r;
                    },
                  )
                }
              >
                {pending ? (manual ? "Guardando…" : "Leyendo perfil… (hasta 1 min)") : manual ? "Añadir cuenta" : "Leer y añadir"}
              </button>
              {scrapingEnabled && (
                <button type="button" className="text-xs text-white/50 underline" onClick={() => setManual((m) => !m)}>
                  {manual ? "Volver a la lectura automática" : "No funciona, introducir cifras a mano"}
                </button>
              )}
            </div>
          </div>

          {error && <p className="text-sm text-[#ff8a73]">{error}</p>}
          <div className="flex gap-2">
            <button className="rounded-lg px-4 py-2 text-sm font-semibold text-white/60 hover:text-white" onClick={() => go(1)}>Atrás</button>
            <button className="vz-auth-primary !w-auto px-6" disabled={pending || accounts.length === 0} onClick={() => run(finishAccountsStep, () => go(3))}>
              Continuar
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu contenido</h1>
            <p className="mt-1 text-sm text-white/60">Para enviarte las campañas que te pegan. Dos clics y listo.</p>
          </div>
          <div>
            <p className="mb-1.5 block text-sm font-semibold">¿Qué tipo de vídeos haces? (hasta 3)</p>
            <div className="flex flex-wrap gap-2">
              {NICHES.map(([v, l]) => {
                const on = niches.includes(v);
                return (
                  <button key={v} type="button" onClick={() => setNiches((xs) => (on ? xs.filter((x) => x !== v) : xs.length < 3 ? [...xs, v] : xs))} className={`rounded-full border px-3 py-1.5 text-sm ${on ? "border-brand bg-brand text-white" : "border-white/20 text-white/80 hover:border-brand"}`}>
                    {l}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="lang">Idioma de tu contenido</label>
            <select id="lang" className="vz-auth-input" value={lang} onChange={(e) => setLang(e.target.value)}>
              {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
          </div>
          {error && <p className="text-sm text-[#ff8a73]">{error}</p>}
          <div className="flex gap-2">
            <button className="rounded-lg px-4 py-2 text-sm font-semibold text-white/60 hover:text-white" onClick={() => go(2)}>Atrás</button>
            <button
              className="vz-auth-primary !w-auto px-6"
              disabled={pending || niches.length === 0}
              onClick={() =>
                run(
                  () => saveNiche({ niches, content_language: lang }),
                  () => go(4),
                )
              }
            >
              Continuar
            </button>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-5">
          <div>
            <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu precio por vídeo</h1>
            <p className="mt-1 text-sm text-white/60">Precio fijo: lo cobras por cada vídeo aprobado, haga las views que haga.</p>
          </div>

          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="audience">¿De dónde es la mayoría de tu audiencia?</label>
            <select id="audience" className="vz-auth-input" value={audience} onChange={(e) => { setAudience(e.target.value); const nf = audienceFactor(e.target.value, params); const ns = views30 > 0 ? suggestedPriceCents(views30, true, params, nf) : null; if (ns) setPrice(ns / 100); }}>
              {AUDIENCE_COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
            </select>
            <p className="mt-1 text-xs text-white/40">Lo ves en TikTok → Perfil → Herramientas del creador → Análisis → Espectadores. No vale lo mismo una view en España que en otro país.</p>
          </div>

          {liveSuggested != null ? (
            <div className="rounded-lg bg-brand/15 p-4 text-sm">
              <p className="text-base">
                Precio sugerido: <strong>{formatEur(liveSuggested)}</strong>
                {!creator.metrics_verified && accounts.every((a) => !a.verified) && <span className="text-white/60"> (con cifras sin verificar)</span>}
              </p>
              <dl className="mt-3 grid gap-1 text-xs text-white/70 sm:grid-cols-3">
                <div><dt className="text-white/40">Views medias por vídeo</dt><dd className="text-white">{formatNumber(views30)}</dd></div>
                <div><dt className="text-white/40">Orientación</dt><dd className="text-white">{params.cpm_eur} € por cada 1.000 views</dd></div>
                <div><dt className="text-white/40">Audiencia {AUDIENCE_COUNTRIES.find(([v]) => v === audience)?.[1] ?? audience}</dt><dd className="text-white">× {factor.toLocaleString("es-ES")}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-white/60">Puedes fijar entre {bounds ? formatEur(bounds.minCents) : ""} y {bounds ? formatEur(bounds.maxCents) : ""}. Un precio más bajo te consigue más campañas; más alto, menos pero mejor pagadas.</p>
            </div>
          ) : (
            <div className="rounded-lg border border-white/10 p-4 text-sm text-white/60">No tenemos cifras suficientes para sugerirte un precio. Pon el tuyo y lo revisaremos contigo.</div>
          )}

          <div>
            <label className="mb-1.5 block text-sm font-semibold" htmlFor="price">Tu precio (€ por vídeo)</label>
            <div className="flex items-center gap-3">
              <input id="price" type="number" className="vz-auth-input max-w-32" min={bounds ? bounds.minCents / 100 : 10} max={bounds ? bounds.maxCents / 100 : 10000} step={5} value={price} onChange={(e) => setPrice(Number(e.target.value))} onBlur={() => setPrice((v) => clamp(v))} />
              {bounds && (
                <input
                  type="range"
                  className="vz-range flex-1"
                  min={bounds.minCents / 100}
                  max={bounds.maxCents / 100}
                  step={5}
                  value={clamp(price)}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  style={{ "--pct": `${((clamp(price) - bounds.minCents / 100) / Math.max(1, (bounds.maxCents - bounds.minCents) / 100)) * 100}%` } as React.CSSProperties}
                />
              )}
            </div>
            {bounds && (
              <div className="mt-1 flex justify-between text-[11px] text-white/40">
                <span>{formatEur(bounds.minCents)}</span>
                <span>{formatEur(bounds.maxCents)}</span>
              </div>
            )}
            <p className="mt-1 text-xs text-white/40">Lo puedes cambiar cuando quieras desde tu perfil.</p>
          </div>
          {error && <p className="text-sm text-[#ff8a73]">{error}</p>}
          <div className="flex gap-2">
            <button className="rounded-lg px-4 py-2 text-sm font-semibold text-white/60 hover:text-white" onClick={() => go(3)}>Atrás</button>
            <button className="vz-auth-primary !w-auto px-6" disabled={pending} onClick={() => run(() => savePrice({ price_eur: Math.round(clamp(price)), audience_country: audience }), () => router.push("/app/creador"))}>
              {pending ? "Guardando…" : "Enviar perfil a revisión"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
