"use client";
import { useState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CAMPAIGN_LIMITS, DELIVERY_OPTIONS, formatBriefsRow, isTikTokUrl, MIN_BRIEF, parseFormatBriefs, tagsText, type FormatBriefs } from "@/lib/campaign-form";
import { CoverUpload } from "./CoverUpload";
import { CAMPAIGN_CPM_LIMITS, estimatedViews, formatEur, formatMoney, formatNumber, VIEWS_CPM, type PricingParams } from "@/lib/pricing";
import { formatPct } from "@/lib/format";
import { fromOrgGross, toOrgGross } from "@/lib/economics";
import { ALL_SERVICES_INFO, ARTIST_SERVICE_OPTIONS, artistServiceOption, choiceForOption, campaignServices, SERVICE_INFO, SERVICE_KEYS, serviceFeesCents, type ServiceChoice, type ServicePrices } from "@/lib/campaign-services";
import { campaignFormats, defaultFormatCpms, FORMAT_INFO, FORMATS, parseCpmByFormat, rangeText, usesFormatCpm, type Format } from "@/lib/campaign-formats";
import { TARGET_CITIES, TARGET_GENDERS } from "@/lib/campaign-target";
import { FormatIcon } from "@/components/app/FormatIcon";
import { tierRangeCents } from "@/lib/cpm-tiers";

/**
 * Campos de contenido de una campaña, compartidos por el formulario del admin y el de la organización (#144).
 * Usan las clases globales (`label`, `input`, `help`), que funcionan en el admin claro y en el panel oscuro.
 * Los nombres coinciden con `campaignContentSchema` (src/lib/campaign-form.ts).
 */
export interface CampaignFieldsBudget {
  /** false: la bolsa se muestra pero no se cambia aquí (campaña publicada: se usa «Ampliar bolsa»). */
  editable: boolean;
  note?: string;
  spentCents?: number;
  /** Texto de `spentCents` (por defecto «Ya gastado»). */
  spentLabel?: string;
  /** Saldo (o saldo libre) de la organización, para avisar si la bolsa lo supera. */
  balanceCents?: number;
  balanceLabel?: string;
  /** Admin (10/11/2026): el presupuesto se escribe en total, con este % de servicio de la organización dentro. */
  grossPct?: number;
  /**
   * Asistente del artista (UI-3, 17/12/2026): bolsa de premios y mínimo de Parámetros, y el % de servicio de la
   * organización para enseñar la bolsa con la regla del artista (neto ÷ (1 − %)).
   */
  wizard?: { prizePct: number; prizeCapEur: number; servicePct: number; minBudgetEur: number };
}

/** Bolsa de premios de un presupuesto total (lo que paga el artista): neto para creadores y como lo ve el artista. */
export function wizardPrize(grossCents: number, w: { prizePct: number; prizeCapEur: number; servicePct: number }): { net: number; shown: number } {
  let net = Math.floor((grossCents * Math.max(0, w.prizePct)) / 100);
  if (w.prizeCapEur > 0) net = Math.min(net, Math.round(w.prizeCapEur * 100));
  return { net, shown: toOrgGross(net, w.servicePct) };
}

function LimitedTextarea({ id, name, label, defaultValue, max, min, placeholder, rows = "min-h-32", help, error, onValue }: { id: string; name: string; label: string; defaultValue: string; max: number; min?: number; placeholder?: string; rows?: string; help?: string; error?: string; onValue?: (v: string) => void }) {
  const [len, setLen] = useState(defaultValue.length);
  return (
    <div className="sm:col-span-2">
      <label className="label" htmlFor={id}>{label}</label>
      <textarea className={`input ${rows}`} id={id} name={name} defaultValue={defaultValue} maxLength={max} minLength={min} required={min != null} placeholder={placeholder} aria-describedby={`${id}-count`} aria-invalid={error ? true : undefined} onChange={(e) => { setLen(e.target.value.length); onValue?.(e.target.value); }} />
      {error && <p className="mt-1 text-xs text-danger">{error}</p>}
      <p id={`${id}-count`} className="help">{help ? `${help} · ` : ""}{formatNumber(len)} / {formatNumber(max)} caracteres</p>
    </div>
  );
}

/** Error de un campo (#267): lo devuelve la acción en fieldErrors. */
function Err({ errors, name }: { errors?: Record<string, string>; name: string }) {
  const m = errors?.[name];
  return m ? <p className="mt-1 text-xs text-danger">{m}</p> : null;
}

/**
 * CPM de la campaña: `editable` false = se ve pero no se cambia aquí (se envía el actual). `pricing`: redondeo, mínimo
 * y máximo de Parámetros para el ejemplo (los mismos que aplica la base de datos).
 */
export interface CampaignFieldsCpm {
  editable: boolean;
  note?: string;
  pricing?: Pick<PricingParams, "round_to_eur" | "min_eur" | "max_eur">;
  /** CPM por formato por defecto (Parámetros), para las campañas nuevas (13/11/2026). */
  formatDefaults?: Record<Format, number>;
}


export { estimatedViews };

/** Pasos del asistente de la app: 1 La canción, 2 Qué tienen que hacer, 3 Presupuesto y fechas. */
export type AppStep = 1 | 2 | 3;

/** Paso de la app en el que está cada campo (para saltar al que tenga un error al enviar). */
export const APP_STEP_OF_FIELD: Record<string, AppStep> = {
  name: 1, artist_name: 1, song_title: 1, sound_url: 1, cover_url: 1,
  formats: 2, platforms: 2, hashtags: 2, services: 2, brief: 2, format_briefs: 2, target_gender: 2, target_cities: 2,
  budget_eur: 3, cpm_eur: 3, suggested_min_eur: 3, suggested_max_eur: 3, max_creators: 3, rules: 3, start_date: 3, end_date: 3,
};

/** CPM de referencia de la app para las views estimadas (especificación de RITMYA: 1,50 € por cada 1.000 views). */
export const APP_VIEWS_CPM_CENTS = 150;

/** Hashtags que aparecen en un texto («#uno … #dos» → "#uno #dos"), como mucho 10: se comprueban al verificar cada vídeo. */
function hashtagsIn(text: string): string {
  return [...new Set([...text.matchAll(/#([\p{L}\p{N}_]{1,60})/gu)].map((m) => m[1]))].slice(0, 10).map((h) => `#${h}`).join(" ");
}

/** Hashtags y menciones del campo («#uno @Dos tres» → "#uno @dos #tres"): una palabra suelta cuenta como hashtag. */
function tagsIn(text: string): string {
  return text
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter((t) => t && t !== "#" && t !== "@")
    .map((t) => (t.startsWith("@") ? `@${t.replace(/^@+/, "").toLowerCase()}` : `#${t.replace(/^#+/, "")}`))
    .join(" ");
}

/** Condición fija de todas las campañas del panel del artista (audios del 10/11/2026). */
const FIXED_RULE = "Vídeo de mínimo 15 segundos";

const cpmText = (n: number | null | undefined) => (n == null ? "" : String(n));

/**
 * Servicios de Ritmya (reunión del 06/11/2026): casillas svc_select, svc_trend y svc_review. Con `prices` (panel del
 * artista) cada una enseña su precio y el total, calculado con la bolsa escrita (en bruto); sin ellos (admin), solo
 * fijan los modos de la campaña, sin cuota. `editable` false: se ven los contratados, sin cambiarlos.
 */
export interface CampaignFieldsServices {
  editable: boolean;
  prices?: ServicePrices;
  note?: string;
}

/**
 * `servicePct` (solo el panel del artista, reunión del 06/11/2026): `v` ya llega con los importes en bruto (con este % de
 * servicio dentro) y se escriben en bruto, con céntimos; el ejemplo del CPM se calcula con el CPM neto (como la base de
 * datos) y se enseña en bruto. Sin él (admin), todo en neto, como siempre.
 */
/** Marca el campo del sound si no es un enlace de TikTok (mismo criterio que el servidor, campaign-form.ts). */
export function checkSoundUrl(el: HTMLInputElement): void {
  const v = el.value.trim();
  el.setCustomValidity(v && !isTikTokUrl(v) ? "El sound tiene que ser un enlace de TikTok (tiktok.com)." : "");
}

export function CampaignFields({ v, budget, errors, cpm = { editable: true }, servicePct, artist: artistProp = false, services, appStep, budgetRequired = true, orgId }: { v?: Partial<Campaign>; budget: CampaignFieldsBudget; errors?: Record<string, string>; cpm?: CampaignFieldsCpm; servicePct?: number; artist?: boolean; services?: CampaignFieldsServices; appStep?: AppStep; /** Asistente: presupuesto obligatorio (app). En la web se puede dejar vacío (sin tope), como antes. */ budgetRequired?: boolean; /** Organización de la campaña (panel del artista), para autorizar la subida de la portada. */ orgId?: string }) {
  // App de iOS (especificación de RITMYA, crear campaña en 3 pasos): todos los campos siguen en el formulario (se envían
  // juntos) y solo se ve el bloque del paso actual. En la web los bloques son `contents` y no cambian nada.
  const stepCls = (n: AppStep) => (appStep == null || appStep === n ? "contents" : "hidden");
  // Panel del artista: importes en bruto, ya convertidos en el servidor (auditoría 14/11/2026).
  const artist = artistProp || servicePct != null;
  const [budgetEur, setBudgetEur] = useState(v?.budget_cents != null ? String(v.budget_cents / 100) : "");
  const [cpmEur, setCpmEur] = useState(cpmText(v?.cpm_eur));
  // Formatos (13/11/2026): casillas sin nombre y un campo oculto «photo_trend,lipsync» (como las redes).
  const [formats, setFormats] = useState<Format[]>(() => campaignFormats(v ?? {}));
  const formatMode = usesFormatCpm(v);
  const savedCpms = parseCpmByFormat(v?.cpm_by_format);
  const defaults = cpm.formatDefaults ?? defaultFormatCpms(cpm.pricing);
  const [formatCpms, setFormatCpms] = useState<Record<Format, string>>(() => Object.fromEntries(FORMATS.map((f) => [f, String(savedCpms?.[f] ?? defaults[f])])) as Record<Format, string>);
  // En bruto los importes guardados pueden llevar céntimos: el paso de 1 € impediría reenviarlos sin tocarlos.
  const eurStep = artist ? "0.01" : "1";
  const budgetCents = budgetEur === "" ? null : Math.round(Number(budgetEur) * 100);
  // Barra del asistente desde el mínimo de Parámetros (antes, 500 € fijos) y bolsa de premios con sus valores (UI-3).
  const sliderMin = Math.max(50, Math.round(budget.wizard?.minBudgetEur ?? 500));
  const sliderMax = Math.max(10_000, sliderMin * 4);
  const prize = budgetCents != null && budgetCents > 0 && budget.wizard ? wizardPrize(budgetCents, budget.wizard) : null;
  const viewsRange = estimatedViews(budget.editable ? budgetCents : (v?.budget_cents ?? null));
  const [chosen, setChosen] = useState<ServiceChoice>(() => campaignServices(v ?? {}));
  // La cuota de «elegir creadores» depende de la bolsa tal como se escribe (en bruto en el panel del artista).
  const fees = services?.prices ? serviceFeesCents(services.prices, chosen, budgetCents) : null;
  // «Creadme el trend» en el panel del artista: el brief lo escribe Ritmya (en el admin, Ritmya lo escribe antes de publicarla).
  const briefOptional = chosen.trend && !!services?.prices;
  // Panel del artista (audios del 10/11/2026, ampliado el 12/11): crear campaña más sencillo. 15 segundos, un vídeo por
  // creador y 3 días para entregar son fijos; sí elige hashtags, máximo € por vídeo y máximo de creadores.
  const simple = artist;
  const [briefText, setBriefText] = useState(v?.brief ?? "");
  // Instrucciones y vídeo de ejemplo por formato (especificación de RITMYA): una pestaña por formato si hay varios.
  const [formatBriefs, setFormatBriefs] = useState<FormatBriefs>(() => parseFormatBriefs(v?.format_briefs));
  const [briefTab, setBriefTab] = useState<Format | null>(null);
  const activeBrief = briefTab && formats.includes(briefTab) ? briefTab : formats[0] ?? null;
  const setFormatBrief = (fmt: Format, key: "brief" | "video_url" | "sound_url", value: string) => setFormatBriefs((cur) => ({ ...cur, [fmt]: { ...cur[fmt], [key]: value } }));
  // Quién puede participar: «Cualquiera / Solo chicos / Solo chicas» y, escondido, filtrar por ciudad.
  const [targetGender, setTargetGender] = useState<string>(v?.target_gender ?? "any");
  const [targetCities, setTargetCities] = useState<string[]>(() => [...(v?.target_cities ?? [])]);
  const [tagText, setTagText] = useState(tagsText(v?.hashtags));
  // Artista: los hashtags y menciones del campo más los hashtags que escriba en la descripción, sin repetir.
  const allTags = [...new Set(`${tagsIn(tagText)} ${hashtagsIn(briefText)}`.split(/\s+/).filter(Boolean))].slice(0, 10).join(" ");
  return (
    <>
      <div data-app-step="1" className={stepCls(1)}>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre de la campaña</label>
        <input className="input" id="name" name="name" defaultValue={v?.name ?? ""} maxLength={CAMPAIGN_LIMITS.name} placeholder="Ej.: Lanzamiento «Una vuelta»" required />
        <Err errors={errors} name="name" />
      </div>
      <div>
        <label className="label" htmlFor="artist_name">Artista</label>
        <input className="input" id="artist_name" name="artist_name" defaultValue={v?.artist_name ?? ""} maxLength={CAMPAIGN_LIMITS.artist_name} required={artistProp} />
        <Err errors={errors} name="artist_name" />
      </div>
      <div>
        <label className="label" htmlFor="song_title">Canción</label>
        <input className="input" id="song_title" name="song_title" defaultValue={v?.song_title ?? ""} maxLength={CAMPAIGN_LIMITS.song_title} required={artistProp} />
        <Err errors={errors} name="song_title" />
      </div>
      <div>
        <label className="label" htmlFor="sound_url">Enlace al sound de TikTok</label>
        {/* UI-02: el enlace se comprueba al salir del paso 1 (setCustomValidity), no al enviar el paso 3; el servidor lo vuelve a validar. */}
        <input className="input" id="sound_url" name="sound_url" defaultValue={v?.sound_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://www.tiktok.com/music/…" inputMode="url" required={artistProp} onInput={(e) => checkSoundUrl(e.currentTarget)} onBlur={(e) => checkSoundUrl(e.currentTarget)} />
        <Err errors={errors} name="sound_url" />
      </div>
      <div>
        <CoverUpload defaultValue={v?.cover_url} orgId={orgId} />
        <Err errors={errors} name="cover_url" />
      </div>
      {/* Sin vídeo de portada ni material (reunión del 09/11/2026): se conservan los que ya tuviera la campaña. */}
      <input type="hidden" name="cover_video_url" value={v?.cover_video_url ?? ""} />
      <input type="hidden" name="material_url" value={v?.material_url ?? ""} />
      </div>
      <div data-app-step="2" className={stepCls(2)}>
      {/* Asistente en la web de escritorio (rejilla de 2 columnas, CampaignForm): a todo el ancho. */}
      <fieldset className={appStep != null ? "md:col-span-2" : undefined}>
        <legend className="label">Formatos</legend>
        <input type="hidden" name="formats" value={formats.join(",")} />
        <div className="flex flex-wrap gap-x-4 gap-y-1 py-1">
          {FORMATS.map((f) => (
            <label key={f} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={formats.includes(f)} onChange={(e) => setFormats((cur) => FORMATS.filter((x) => (x === f ? e.target.checked : cur.includes(x))))} />
              {FORMAT_INFO[f].label}
            </label>
          ))}
        </div>
        <Err errors={errors} name="formats" />
        <p className="help">Uno, varios o los tres. Cada creador elige cuál hace al proponer, y pueden filtrar las campañas por formato.</p>
      </fieldset>
      <input type="hidden" name="format_briefs" value={JSON.stringify(formatBriefsRow(formatBriefs, formats))} />
      {activeBrief && (
        <fieldset className="sm:col-span-2">
          <legend className="label">{formats.length > 1 ? "Instrucciones para cada formato (opcional)" : `Instrucciones de ${FORMAT_INFO[activeBrief].label.toLowerCase()} (opcional)`}</legend>
          {formats.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1.5" role="tablist" aria-label="Formato">
              {formats.map((fmt) => (
                <button key={fmt} type="button" role="tab" aria-selected={fmt === activeBrief} aria-controls="format-brief-panel" onClick={() => setBriefTab(fmt)} className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold ${fmt === activeBrief ? "border-foreground bg-foreground text-background" : "border-border"}`}>
                  <FormatIcon format={fmt} size={15} /> {FORMAT_INFO[fmt].label}
                </button>
              ))}
            </div>
          )}
          <div id="format-brief-panel" role={formats.length > 1 ? "tabpanel" : undefined} className="grid gap-2">
            <label className="sr-only" htmlFor="format-brief-video">Vídeo de referencia</label>
            <input className="input" id="format-brief-video" type="url" inputMode="url" value={formatBriefs[activeBrief]?.video_url ?? ""} onChange={(e) => setFormatBrief(activeBrief, "video_url", e.target.value)} placeholder="Vídeo de referencia (enlace de TikTok, opcional)" maxLength={CAMPAIGN_LIMITS.url} />
            <label className="sr-only" htmlFor="format-brief-sound">Sonido de este formato</label>
            <input className="input" id="format-brief-sound" type="url" inputMode="url" value={formatBriefs[activeBrief]?.sound_url ?? ""} onChange={(e) => setFormatBrief(activeBrief, "sound_url", e.target.value)} placeholder="Sonido solo para este formato (si es distinto, opcional)" maxLength={CAMPAIGN_LIMITS.url} />
            <label className="sr-only" htmlFor="format-brief-text">Instrucciones</label>
            <textarea className="input min-h-24" id="format-brief-text" value={formatBriefs[activeBrief]?.brief ?? ""} onChange={(e) => setFormatBrief(activeBrief, "brief", e.target.value)} placeholder={`Qué tiene que hacer quien elija ${FORMAT_INFO[activeBrief].label.toLowerCase()}`} maxLength={CAMPAIGN_LIMITS.formatBrief} />
          </div>
          <Err errors={errors} name="format_briefs" />
          <p className="help">{formats.length > 1 ? "Cada formato tiene su vídeo de referencia, su sonido y sus instrucciones. El influencer ve los del formato que elija; sin sonido propio, el de la campaña (los informes de audio miden el de la campaña)." : "El influencer las ve junto a la descripción de la campaña."}</p>
        </fieldset>
      )}
      {/* Solo TikTok por ahora (reunión del 09/11/2026). */}
      <input type="hidden" name="platforms" value="tiktok" />
      <Err errors={errors} name="platforms" />
      {(
      <div className="sm:col-span-2">
        <label className="label" htmlFor="hashtags">Hashtags y/o menciones obligatorias (opcional)</label>
        {simple ? (
          <>
            <input type="hidden" name="hashtags" value={allTags} />
            <input className="input" id="hashtags" value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder="#nombredelacancion @nombredelartista" maxLength={700} />
          </>
        ) : (
          <input className="input" id="hashtags" name="hashtags" defaultValue={tagsText(v?.hashtags)} placeholder="#nombredelacancion @nombredelartista" maxLength={700} />
        )}
        <Err errors={errors} name="hashtags" />
        <p className="help">Hashtags con # y menciones con @ (por ejemplo, la cuenta del artista), como mucho 10 en total. Los creadores los ven en las reglas de la campaña y se comprueban al verificar el enlace de cada vídeo.{simple ? " Los hashtags que escribas en la descripción cuentan igual." : ""}</p>
      </div>
      )}
      {services && (
        <fieldset className="sm:col-span-2">
          <legend className="label">Servicios de Ritmya{services.prices ? " (opcionales, se cobran aparte del presupuesto)" : ""}</legend>
          {services.prices ? (
            /* Panel del artista (audios del 10/11/2026): tres opciones, una sola a la vez. */
            <div className="grid gap-2 py-1" role="radiogroup">
              {!services.editable && <input type="hidden" name="svc_option" value={artistServiceOption(chosen)} />}
              {[{ key: "none" as const, label: "Sin servicios", help: "Vosotros elegís a los creadores y aprobáis sus vídeos." }, ...ARTIST_SERVICE_OPTIONS].map((o) => {
                const on = artistServiceOption(chosen) === o.key;
                const fee = o.key === "none" ? 0 : serviceFeesCents(services.prices!, choiceForOption(o.key), budgetCents).total;
                return (
                  <label key={o.key} className={`flex min-h-11 items-start gap-2 rounded-lg border p-2 text-sm ${on ? "border-brand/50 bg-brand/5" : "border-border"}`}>
                    <input type="radio" className="mt-1" name={services.editable ? "svc_option" : undefined} value={o.key} checked={on} disabled={!services.editable} onChange={() => setChosen(choiceForOption(o.key))} />
                    <span>
                      <span className="font-medium">{o.label}</span>
                      {fee > 0 && <span className="ml-1 font-semibold">· {formatMoney(fee)}</span>}
                      <span className="help block">{o.help}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
          <div className="grid gap-2 py-1">
            <label className="flex min-h-11 items-start gap-2 rounded-lg border border-brand/40 bg-brand/5 p-2 text-sm">
              {!services.editable && chosen.all && <input type="hidden" name="svc_all" value="on" />}
              <input type="checkbox" className="mt-1" name={services.editable ? "svc_all" : undefined} checked={!!chosen.all} disabled={!services.editable} onChange={() => setChosen((cur) => (cur.all ? { select: false, trend: false, review: false } : { select: true, trend: true, review: true, all: true }))} />
              <span>
                <span className="font-medium">{ALL_SERVICES_INFO.label}</span>
                <span className="help block">{ALL_SERVICES_INFO.help}</span>
              </span>
            </label>
            {!chosen.all && SERVICE_KEYS.map((k) => (
              <label key={k} className="flex min-h-11 items-start gap-2 text-sm">
                {/* Sin poder cambiarlos, se envían los actuales (una casilla desactivada no viaja en el formulario). */}
                {!services.editable && chosen[k] && <input type="hidden" name={`svc_${k}`} value="on" />}
                <input type="checkbox" className="mt-1" name={services.editable ? `svc_${k}` : undefined} checked={chosen[k]} disabled={!services.editable} onChange={() => setChosen((cur) => ({ ...cur, [k]: !cur[k] }))} />
                <span>
                  <span className="font-medium">{SERVICE_INFO[k].label}</span>
                  <span className="help block">{SERVICE_INFO[k].help}</span>
                </span>
              </label>
            ))}
          </div>
          )}
          <Err errors={errors} name="services" />
          {fees && fees.total > 0 && <p className="help font-semibold">Servicios: {formatMoney(fees.total)}. Se cobran a tu saldo, aparte del presupuesto, cuando Ritmya publica la campaña.</p>}
          {services.note && <p className="help">{services.note}</p>}
        </fieldset>
      )}
      {simple ? (
        <LimitedTextarea id="brief" name="brief" label={briefOptional ? "Descripción y requisitos de la campaña (opcional)" : "Descripción y requisitos de la campaña"} defaultValue={v?.brief ?? ""} max={CAMPAIGN_LIMITS.brief} min={appStep != null && !briefOptional ? MIN_BRIEF : undefined} placeholder={"Qué tiene que hacer el creador y qué tiene que poner en la descripción del vídeo: hashtags, a quién etiquetar…\nEj.: Baila el estribillo. Pon #unavuelta #artista y etiqueta a @artista."} help={briefOptional ? "Ritmya crea el trend y completa la descripción" : `Mínimo ${MIN_BRIEF} caracteres. Los #hashtags que escribas se comprueban en cada vídeo publicado (como mucho 10)`} error={errors?.brief ?? errors?.hashtags} onValue={setBriefText} />
      ) : (
        <LimitedTextarea id="brief" name="brief" label={briefOptional ? "Descripción para los creadores (opcional)" : "Descripción para los creadores (obligatoria)"} defaultValue={v?.brief ?? ""} max={CAMPAIGN_LIMITS.brief} placeholder="Qué tipo de vídeo, qué parte del sound usar, qué no hacer, hashtags, menciones…" help={briefOptional ? "Ritmya crea el trend y completa el brief" : chosen.trend && services ? `«Creadme el trend»: escribe el brief del trend (mínimo ${MIN_BRIEF} caracteres) antes de publicarla` : `Mínimo ${MIN_BRIEF} caracteres`} error={errors?.brief} />
      )}
      <fieldset className="sm:col-span-2">
        <legend className="label">Quién puede participar</legend>
        <div className="grid grid-cols-3 gap-2 py-1" role="radiogroup" aria-label="Quién puede participar">
          {TARGET_GENDERS.map(([k, label]) => (
            <label key={k} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 text-center text-sm font-semibold ${targetGender === k ? "border-brand/60 bg-brand/10" : "border-border"}`}>
              <input type="radio" className="sr-only" name="target_gender" value={k} checked={targetGender === k} onChange={() => setTargetGender(k)} />
              {label}
            </label>
          ))}
        </div>
        <Err errors={errors} name="target_gender" />
        <input type="hidden" name="target_cities" value={targetCities.join(",")} />
        <details className="mt-2" open={targetCities.length > 0}>
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">Filtrar por ciudad{targetCities.length ? ` (${targetCities.join(", ")})` : ""}</summary>
          <div className="flex flex-wrap gap-x-4 gap-y-1 pb-1">
            {TARGET_CITIES.map((city) => (
              <label key={city} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={targetCities.includes(city)} onChange={(e) => setTargetCities((cur) => TARGET_CITIES.filter((x) => (x === city ? e.target.checked : cur.includes(x))))} />
                {city}
              </label>
            ))}
          </div>
          <p className="help">Sin marcar ninguna, toda España. Solo verán la campaña los creadores de las ciudades marcadas.</p>
        </details>
        <Err errors={errors} name="target_cities" />
      </fieldset>
      </div>
      <div data-app-step="3" className={stepCls(3)}>
      <div>
        <label className="label" htmlFor="budget_eur">{budget.grossPct != null ? "Presupuesto total de la campaña (€, lo que paga el artista)" : "Presupuesto de la campaña (€)"}</label>
        {budget.editable ? (
          <>
            <input className="input" id="budget_eur" name="budget_eur" type="number" inputMode="decimal" step={eurStep} min="1" value={budgetEur} onChange={(e) => setBudgetEur(e.target.value)} required={(appStep != null || artistProp) && budgetRequired} />
            {appStep != null && (
              <div className="mt-3" data-no-swipe>
                <input type="range" className="w-full accent-brand" min={sliderMin} max={sliderMax} step={50} value={Math.min(sliderMax, Math.max(sliderMin, Number(budgetEur) || sliderMin))} onChange={(e) => setBudgetEur(e.target.value)} aria-label="Presupuesto de la campaña" />
                <div className="flex justify-between text-xs text-muted"><span>{formatEur(sliderMin * 100)}</span><span>{formatEur(sliderMax * 100)}</span></div>
                {budgetCents != null && budgetCents > 0 && (
                  <div className="mt-3 rounded-2xl bg-cream px-4 py-3 text-[15px]">
                    <p><strong className="tabular-nums">≈ {formatNumber(Math.round((budgetCents / APP_VIEWS_CPM_CENTS) * 1000))}</strong> views estimadas</p>
                    {prize && prize.net > 0 && budget.wizard && (
                      <p className="mt-0.5 text-sm text-muted">
                        Incluye {formatMoney(prize.shown)} de bolsa de premios para el top 3{prize.shown !== prize.net ? ` (${formatMoney(prize.net)} en premios para los creadores)` : ""}
                        {budget.wizard.prizeCapEur > 0 ? `, con un máximo de ${formatMoney(toOrgGross(Math.round(budget.wizard.prizeCapEur * 100), budget.wizard.servicePct))}` : ""}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <p className="py-2 text-sm font-medium">{v?.budget_cents != null ? formatMoney(v.budget_cents) : "Sin tope"}</p>
        )}
        <Err errors={errors} name="budget_eur" />
        {/* En el panel del artista, solo el saldo libre como dato (reunión del 09/11/2026); en el admin, la explicación. */}
        {budget.grossPct != null && budgetCents != null && budgetCents > 0 && <p className="help">Servicio de Ritmya ({formatPct(budget.grossPct)}): {formatMoney(budgetCents - fromOrgGross(budgetCents, budget.grossPct))} · para creadores: {formatMoney(fromOrgGross(budgetCents, budget.grossPct))}.</p>}
        {artist ? (budget.note ? <p className="help">{budget.note}</p> : budget.balanceCents != null && <p className="help">Saldo libre: {formatMoney(budget.balanceCents)}</p>) : budget.note ? <p className="help">{budget.note}</p> : budget.grossPct == null && <p className="help">Va íntegra a creadores: una parte se reserva para la bolsa de premios del top 3 y el resto paga los vídeos aprobados a su precio acordado. El servicio de Ritmya ya se cobró en el ingreso de la organización.</p>}
        {budget.spentCents != null && budget.spentCents > 0 && <p className="help">{budget.spentLabel ?? "Ya gastado"}: {formatMoney(budget.spentCents)} (el presupuesto no puede ser menor).</p>}
        {budget.editable && budgetCents != null && budget.balanceCents != null && budgetCents > budget.balanceCents && (
          <p className="help">Supera {budget.balanceLabel ?? "el saldo actual de la organización"} ({formatMoney(budget.balanceCents)}): el presupuesto se gasta igual y la diferencia quedará pendiente de ingresar.</p>
        )}
      </div>
      {/* Panel del artista (10/11/2026): sin CPM a la vista (lo fija Ritmya); en su lugar, las views estimadas con el presupuesto. */}
      {artist && !cpm.editable ? (
        /* En el asistente queda vacío: en la web de escritorio no ocupa una celda de la rejilla. */
        <div className={appStep != null ? "md:hidden" : undefined}>
          <input type="hidden" name="cpm_eur" value={cpmText(v?.cpm_eur)} />
          {appStep == null && (
            <>
              <p className="label">Views estimadas</p>
              <p className="py-2 text-sm font-semibold">{viewsRange ? `Entre ${formatNumber(viewsRange.min)} y ${formatNumber(viewsRange.max)} views` : "Escribe el presupuesto"}</p>
              <p className="help">Estimación con tu presupuesto: entre {formatMoney(VIEWS_CPM.max * 100)} y {formatMoney(VIEWS_CPM.min * 100)} por cada 1.000 views, según los creadores que entren.</p>
            </>
          )}
        </div>
      ) : !artist && formatMode ? (
        /* Admin (13/11/2026): CPM del creador por formato; el artista no lo ve. */
        <fieldset>
          <legend className="label">CPM por formato (€ por 1.000 views)</legend>
          <input type="hidden" name="cpm_mode" value="format" />
          <input type="hidden" name="cpm_eur" value="" />
          {formats.length ? (
            <div className="grid grid-cols-3 gap-2">
              {formats.map((f) => (
                <div key={f}>
                  <label className="text-xs text-muted" htmlFor={`cpm_${f}`}>{FORMAT_INFO[f].label}</label>
                  {cpm.editable ? (
                    <input className="input" id={`cpm_${f}`} name={`cpm_${f}`} type="number" inputMode="decimal" step="0.01" min={CAMPAIGN_CPM_LIMITS.min} max={CAMPAIGN_CPM_LIMITS.max} value={formatCpms[f]} onChange={(e) => setFormatCpms((x) => ({ ...x, [f]: e.target.value }))} />
                  ) : (
                    <>
                      <input type="hidden" name={`cpm_${f}`} value={formatCpms[f]} />
                      <p className="py-2 text-sm font-medium">{formatCpms[f]}</p>
                    </>
                  )}
                  <Err errors={errors} name={`cpm_${f}`} />
                </div>
              ))}
            </div>
          ) : (
            <p className="py-2 text-sm text-muted">Elige los formatos de la campaña.</p>
          )}
          <p className="help">
            {cpm.note ??
              `Desde el 19/11/2026 el CPM ya no fija el rango del creador: lo fija la tabla de tramos de views, igual en todas las campañas${formats.length ? ` (con 100.000 views: ${formats.map((f) => { const r = tierRangeCents(100_000, f)!; return `${FORMAT_INFO[f].label} ${rangeText(r.minCents, r.maxCents)}`; }).join(", ")})` : ""}, sin pasar del máximo por vídeo. Este CPM se guarda solo como referencia.`}
          </p>
        </fieldset>
      ) : (
      <div>
        <input type="hidden" name="cpm_mode" value="legacy" />
        <label className="label" htmlFor="cpm_eur">CPM (€ por 1.000 views, opcional)</label>
        {cpm.editable ? (
          <input className="input" id="cpm_eur" name="cpm_eur" type="number" inputMode="decimal" step="0.01" min={CAMPAIGN_CPM_LIMITS.min} max={CAMPAIGN_CPM_LIMITS.max} value={cpmEur} onChange={(e) => setCpmEur(e.target.value)} placeholder="Sin CPM" aria-describedby="cpm_eur-help" />
        ) : (
          <>
            <input type="hidden" name="cpm_eur" value={cpmText(v?.cpm_eur)} />
            <p className="py-2 text-sm font-medium">{v?.cpm_eur != null ? `${formatMoney(Math.round(Number(v.cpm_eur) * 100))} por 1.000 views` : "Sin CPM"}</p>
          </>
        )}
        <Err errors={errors} name="cpm_eur" />
        <p id="cpm_eur-help" className="help">
          {cpm.note ??
            "Ya no fija el precio (19/11/2026): cada creador propone dentro del rango de su tramo de views y su formato, el artista acepta o hace contraoferta, y el presupuesto descuenta lo acordado. Se guarda solo como referencia."}
        </p>
      </div>
      )}
      {simple ? (
        <div>
          <input type="hidden" name="suggested_min_eur" value={v?.suggested_min_cents != null ? v.suggested_min_cents / 100 : ""} />
          <label className="label" htmlFor="suggested_max_eur">Máximo € por vídeo (opcional)</label>
          <input className="input" id="suggested_max_eur" name="suggested_max_eur" type="number" inputMode="decimal" step={eurStep} min="0" defaultValue={v?.suggested_max_cents != null ? v.suggested_max_cents / 100 : ""} placeholder="Sin máximo" />
          <Err errors={errors} name="suggested_max_eur" />
          <p className="help">Ningún creador podrá proponer por encima.</p>
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="suggested_min_eur">Orientación mín. por vídeo (€)</label>
          <input className="input" id="suggested_min_eur" name="suggested_min_eur" type="number" inputMode="decimal" step={eurStep} min="0" defaultValue={v?.suggested_min_cents != null ? v.suggested_min_cents / 100 : ""} />
          <Err errors={errors} name="suggested_min_eur" />
        </div>
        <div>
          <label className="label" htmlFor="suggested_max_eur">Orientación máx. por vídeo (€)</label>
          <input className="input" id="suggested_max_eur" name="suggested_max_eur" type="number" step={eurStep} min="0" defaultValue={v?.suggested_max_cents != null ? v.suggested_max_cents / 100 : ""} />
        <Err errors={errors} name="suggested_max_eur" />
          <p className="help">{budget.grossPct != null || artist ? "Como lo ve el artista: el máximo es un tope (nadie propone por encima). Con un CPM único (campañas anteriores) no se usa." : "El máximo es un tope: nadie propone por encima. Con un CPM único (campañas anteriores) no se usa."}</p>
        </div>
      </div>
      )}
      {simple ? (
        <div className="sm:col-span-2">
          <input type="hidden" name="rules" value={v ? (v.rules ?? FIXED_RULE) : FIXED_RULE} />
          <input type="hidden" name="max_videos_per_creator" value="1" />
          <input type="hidden" name="delivery_days" value={v?.delivery_days ?? 3} />
          <div className="mb-3 max-w-xs">
            <label className="label" htmlFor="max_creators">Máximo de creadores (opcional)</label>
            <input className="input" id="max_creators" name="max_creators" type="number" min="1" step="1" defaultValue={v?.max_creators ?? ""} placeholder="Los que permita el presupuesto" />
            <Err errors={errors} name="max_creators" />
          </div>
          <p className="label">Condiciones de todas las campañas</p>
          <p className="help">Un vídeo por creador, de mínimo 15 segundos, entregado en {v?.delivery_days && v.delivery_days !== 3 ? `${v.delivery_days} días` : "3 días"} desde que se le acepta.</p>
        </div>
      ) : (
        <>
      <LimitedTextarea id="rules" name="rules" label="Condiciones (una por línea)" defaultValue={v ? (v.rules ?? "") : "Vídeo de mínimo 15 segundos"} max={CAMPAIGN_LIMITS.rules} rows="min-h-20" placeholder={"Vídeo con tu cara\nUsar el sound completo sin cortar\nEtiquetar a @artista"} error={errors?.rules} />
      <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor="max_creators">Máx. creadores</label>
          <input className="input" id="max_creators" name="max_creators" type="number" min="1" step="1" defaultValue={v?.max_creators ?? ""} />
          <Err errors={errors} name="max_creators" />
        </div>
        {/* Un vídeo por creador (reunión del 09/11/2026). */}
        <input type="hidden" name="max_videos_per_creator" value="1" />
        <div>
          <label className="label" htmlFor="delivery_days">Plazo para entregar el vídeo</label>
          <select className="input" id="delivery_days" name="delivery_days" defaultValue={v?.delivery_days ?? 3}>
            {DELIVERY_OPTIONS.map(([d, l]) => (<option key={d} value={d}>{l}</option>))}
          </select>
          <p className="help">Desde que se acepta al creador.</p>
        </div>
      </div>
        </>
      )}
      <div>
        <label className="label" htmlFor="start_date">Inicio</label>
        <input className="input" id="start_date" name="start_date" type="date" defaultValue={v?.start_date ?? ""} />
        <Err errors={errors} name="start_date" />
      </div>
      {/* Todas las campañas duran un mes (reunión del 07/11/2026): el fin lo pone la base de datos al publicarla. */}
      <div>
        <p className="label">Duración</p>
        <p className="input flex items-center text-muted">Un mes{v?.end_date ? ` · termina el ${v.end_date.split("-").reverse().join("/")}` : " desde que se publica"}</p>
        <input type="hidden" name="end_date" value={v?.end_date ?? ""} />
        <Err errors={errors} name="end_date" />
      </div>
      </div>
    </>
  );
}
