"use client";
import { useState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CAMPAIGN_LIMITS, CAMPAIGN_PLATFORMS, DELIVERY_OPTIONS, MIN_BRIEF } from "@/lib/campaign-form";
import { platformLabel } from "@/lib/platforms";
import { CAMPAIGN_CPM_LIMITS, cpmPriceCents, formatMoney, formatNumber, type PricingParams } from "@/lib/pricing";
import { orgCpmToNet, toOrgGross } from "@/lib/economics";
import { campaignServices, CONTENT_TYPE_INFO, CONTENT_TYPES, SERVICE_INFO, SERVICE_KEYS, serviceFeesCents, type ServiceChoice, type ServicePrices } from "@/lib/campaign-services";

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
}

function LimitedTextarea({ id, name, label, defaultValue, max, placeholder, rows = "min-h-32", help, error }: { id: string; name: string; label: string; defaultValue: string; max: number; placeholder?: string; rows?: string; help?: string; error?: string }) {
  const [len, setLen] = useState(defaultValue.length);
  return (
    <div className="sm:col-span-2">
      <label className="label" htmlFor={id}>{label}</label>
      <textarea className={`input ${rows}`} id={id} name={name} defaultValue={defaultValue} maxLength={max} placeholder={placeholder} aria-describedby={`${id}-count`} aria-invalid={error ? true : undefined} onChange={(e) => setLen(e.target.value.length)} />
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
}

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
export function CampaignFields({ v, budget, errors, cpm = { editable: true }, servicePct, services }: { v?: Partial<Campaign>; budget: CampaignFieldsBudget; errors?: Record<string, string>; cpm?: CampaignFieldsCpm; servicePct?: number; services?: CampaignFieldsServices }) {
  const [budgetEur, setBudgetEur] = useState(v?.budget_cents != null ? String(v.budget_cents / 100) : "");
  const [cpmEur, setCpmEur] = useState(cpmText(v?.cpm_eur));
  const cpmValue = cpmEur.trim() === "" ? null : Number(cpmEur.replace(",", "."));
  const cpmNet = cpmValue != null && Number.isFinite(cpmValue) ? (servicePct ? orgCpmToNet(cpmValue, null, servicePct) : cpmValue) : null;
  const cpmExample = cpmNet != null ? toOrgGross(cpmPriceCents(20_000, cpmNet, cpm.pricing), servicePct) : null;
  // En bruto los importes guardados pueden llevar céntimos: el paso de 1 € impediría reenviarlos sin tocarlos.
  const eurStep = servicePct ? "0.01" : "1";
  const budgetCents = budgetEur === "" ? null : Math.round(Number(budgetEur) * 100);
  // Redes (#290): casillas, enviadas juntas en un campo oculto ("tiktok,instagram") para no perder valores.
  const [platforms, setPlatforms] = useState<string[]>(v?.platforms?.length ? v.platforms.filter((p) => p !== "facebook") : ["tiktok"]);
  const toggle = (p: string) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  const [chosen, setChosen] = useState<ServiceChoice>(() => campaignServices(v ?? {}));
  // La cuota de «elegir creadores» depende de la bolsa tal como se escribe (en bruto en el panel del artista).
  const fees = services?.prices ? serviceFeesCents(services.prices, chosen, budgetCents) : null;
  // «Creadme el trend» en el panel del artista: el brief lo escribe Ritmya (en el admin, Ritmya lo escribe antes de publicarla).
  const briefOptional = chosen.trend && !!services?.prices;
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre de la campaña</label>
        <input className="input" id="name" name="name" defaultValue={v?.name ?? ""} maxLength={CAMPAIGN_LIMITS.name} placeholder="Ej.: Lanzamiento «Una vuelta»" required />
        <Err errors={errors} name="name" />
      </div>
      <div>
        <label className="label" htmlFor="artist_name">Artista</label>
        <input className="input" id="artist_name" name="artist_name" defaultValue={v?.artist_name ?? ""} maxLength={CAMPAIGN_LIMITS.artist_name} />
      </div>
      <div>
        <label className="label" htmlFor="song_title">Canción</label>
        <input className="input" id="song_title" name="song_title" defaultValue={v?.song_title ?? ""} maxLength={CAMPAIGN_LIMITS.song_title} />
      </div>
      <div>
        <label className="label" htmlFor="sound_url">Enlace al sound (TikTok, Instagram o YouTube)</label>
        <input className="input" id="sound_url" name="sound_url" defaultValue={v?.sound_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://www.tiktok.com/music/…" inputMode="url" />
        <Err errors={errors} name="sound_url" />
      </div>
      <div>
        <label className="label" htmlFor="cover_url">Portada (URL de imagen o GIF)</label>
        <input className="input" id="cover_url" name="cover_url" defaultValue={v?.cover_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://…" inputMode="url" />
        <Err errors={errors} name="cover_url" />
      </div>
      <div>
        <label className="label" htmlFor="cover_video_url">Vídeo de portada (URL mp4, opcional)</label>
        <input className="input" id="cover_video_url" name="cover_video_url" defaultValue={v?.cover_video_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://…/clip.mp4" inputMode="url" />
        <Err errors={errors} name="cover_video_url" />
        <p className="help">10–12 s en bucle, sin sonido. Si lo pones, sustituye a la imagen en la página de la campaña.</p>
      </div>
      <div>
        <label className="label" htmlFor="material_url">Material (carpeta de Drive, Dropbox…)</label>
        <input className="input" id="material_url" name="material_url" defaultValue={v?.material_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://drive.google.com/…" inputMode="url" />
        <Err errors={errors} name="material_url" />
      </div>
      <div>
        <label className="label" htmlFor="content_type">Tipo de campaña</label>
        <select className="input" id="content_type" name="content_type" defaultValue={v?.content_type ?? "other"}>
          {CONTENT_TYPES.map((t) => (<option key={t} value={t}>{CONTENT_TYPE_INFO[t].label}</option>))}
        </select>
        <Err errors={errors} name="content_type" />
        <p className="help">Los creadores pueden filtrar las campañas por tipo.</p>
      </div>
      <fieldset className="sm:col-span-2">
        <legend className="label">Redes en las que se publica</legend>
        <input type="hidden" name="platforms" value={platforms.join(",")} />
        <div className="flex flex-wrap gap-4 py-1">
          {CAMPAIGN_PLATFORMS.map((p) => (
            <label key={p} className="inline-flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" checked={platforms.includes(p)} onChange={() => toggle(p)} /> {platformLabel(p)}
            </label>
          ))}
        </div>
        <Err errors={errors} name="platforms" />
        <p className="help">{platforms.length ? "Cada creador participa con una de estas redes y su cuenta vinculada." : "Elige al menos una red."}</p>
      </fieldset>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="hashtags">Hashtags obligatorios</label>
        <input className="input" id="hashtags" name="hashtags" defaultValue={(v?.hashtags ?? []).map((h) => `#${h}`).join(" ")} placeholder="#nombredelacancion #nombredelartista" maxLength={700} />
        <Err errors={errors} name="hashtags" />
        <p className="help">Como mucho 10. Se comprueban al verificar el enlace de cada vídeo publicado.</p>
      </div>
      {services && (
        <fieldset className="sm:col-span-2">
          <legend className="label">Servicios de Ritmya{services.prices ? " (opcionales, se cobran aparte de la bolsa)" : ""}</legend>
          <div className="grid gap-2 py-1">
            {SERVICE_KEYS.map((k) => (
              <label key={k} className="flex min-h-11 items-start gap-2 text-sm">
                {/* Sin poder cambiarlos, se envían los actuales (una casilla desactivada no viaja en el formulario). */}
                {!services.editable && chosen[k] && <input type="hidden" name={`svc_${k}`} value="on" />}
                <input type="checkbox" className="mt-1" name={services.editable ? `svc_${k}` : undefined} checked={chosen[k]} disabled={!services.editable} onChange={() => setChosen((cur) => ({ ...cur, [k]: !cur[k] }))} />
                <span>
                  <span className="font-medium">{SERVICE_INFO[k].label}</span>
                  {fees && <span className="ml-1 font-semibold">· {formatMoney(serviceFeesCents(services.prices!, { [k]: true }, budgetCents).total)}</span>}
                  <span className="help block">{SERVICE_INFO[k].help}{k === "select" && services.prices ? ` ${formatMoney(Math.round(services.prices.select_fee_per_1000 * 100))} por cada ${formatMoney(100_000)} de bolsa, mínimo ${formatMoney(Math.round(services.prices.select_fee_min * 100))}.` : ""}</span>
                </span>
              </label>
            ))}
          </div>
          <Err errors={errors} name="services" />
          {fees && fees.total > 0 && <p className="help font-semibold">Servicios: {formatMoney(fees.total)}. Se cobran a tu saldo, aparte de la bolsa, cuando Ritmya publica la campaña.</p>}
          {services.note && <p className="help">{services.note}</p>}
        </fieldset>
      )}
      <LimitedTextarea id="brief" name="brief" label={briefOptional ? "Brief para los creadores (opcional)" : "Brief para los creadores"} defaultValue={v?.brief ?? ""} max={CAMPAIGN_LIMITS.brief} placeholder="Qué tipo de vídeo, qué parte del sound usar, qué no hacer, hashtags, menciones…" help={briefOptional ? "Ritmya crea el trend y completa el brief" : chosen.trend && services ? `«Creadme el trend»: escribe el brief del trend (mínimo ${MIN_BRIEF} caracteres) antes de publicarla` : `Mínimo ${MIN_BRIEF} caracteres`} error={errors?.brief} />
      <div>
        <label className="label" htmlFor="budget_eur">Bolsa para creadores (€)</label>
        {budget.editable ? (
          <input className="input" id="budget_eur" name="budget_eur" type="number" step={eurStep} min="1" value={budgetEur} onChange={(e) => setBudgetEur(e.target.value)} />
        ) : (
          <p className="py-2 text-sm font-medium">{v?.budget_cents != null ? formatMoney(v.budget_cents) : "Sin tope"}</p>
        )}
        <Err errors={errors} name="budget_eur" />
        <p className="help">{budget.note ?? "Va íntegra a creadores: una parte se reserva para la bolsa de premios del top 3 y el resto paga los vídeos aprobados a su precio acordado. El servicio de Ritmya ya se cobró en el ingreso de la organización. Sin bolsa, el único límite es el saldo de la organización."}</p>
        {budget.spentCents != null && budget.spentCents > 0 && <p className="help">{budget.spentLabel ?? "Ya gastado"}: {formatMoney(budget.spentCents)} (la bolsa no puede ser menor).</p>}
        {budget.editable && budgetCents != null && budget.balanceCents != null && budgetCents > budget.balanceCents && (
          <p className="help text-warn">La bolsa supera {budget.balanceLabel ?? "el saldo actual de la organización"} ({formatMoney(budget.balanceCents)}): los vídeos solo se podrán aprobar mientras haya saldo.</p>
        )}
      </div>
      <div>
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
            (cpmExample != null
              ? `Cada vídeo ${servicePct != null ? "te cuesta" : "cuesta a la bolsa"} la media de views del creador / 1.000 × CPM, sin negociar (con el redondeo y los mínimos y máximos de la plataforma). Ej.: con 20.000 views de media, ${formatMoney(cpmExample)} por vídeo.`
              : `Vacío: cada creador propone su precio. Con CPM, cada vídeo ${servicePct != null ? "te cuesta" : "cuesta a la bolsa"} la media de views del creador / 1.000 × CPM, sin negociar.`)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="suggested_min_eur">Orientación mín. por vídeo (€)</label>
          <input className="input" id="suggested_min_eur" name="suggested_min_eur" type="number" step={eurStep} min="0" defaultValue={v?.suggested_min_cents != null ? v.suggested_min_cents / 100 : ""} />
          <Err errors={errors} name="suggested_min_eur" />
        </div>
        <div>
          <label className="label" htmlFor="suggested_max_eur">Orientación máx. por vídeo (€)</label>
          <input className="input" id="suggested_max_eur" name="suggested_max_eur" type="number" step={eurStep} min="0" defaultValue={v?.suggested_max_cents != null ? v.suggested_max_cents / 100 : ""} />
        <Err errors={errors} name="suggested_max_eur" />
          <p className="help">Solo informa al creador; él propone su precio. Con CPM no se usa.</p>
        </div>
      </div>
      <LimitedTextarea id="rules" name="rules" label="Reglas (una por línea)" defaultValue={v?.rules ?? ""} max={CAMPAIGN_LIMITS.rules} rows="min-h-20" placeholder={"Vídeo con tu cara\nUsar el sound completo sin cortar\nEtiquetar a @artista"} error={errors?.rules} />
      <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="max_creators">Máx. creadores</label>
          <input className="input" id="max_creators" name="max_creators" type="number" min="1" step="1" defaultValue={v?.max_creators ?? ""} />
          <Err errors={errors} name="max_creators" />
        </div>
        <div>
          <label className="label" htmlFor="max_videos_per_creator">Máx. vídeos por creador</label>
          <input className="input" id="max_videos_per_creator" name="max_videos_per_creator" type="number" min="1" step="1" defaultValue={v?.max_videos_per_creator ?? ""} />
          <Err errors={errors} name="max_videos_per_creator" />
        </div>
        <div>
          <label className="label" htmlFor="delivery_days">Plazo del primer vídeo</label>
          <select className="input" id="delivery_days" name="delivery_days" defaultValue={v?.delivery_days ?? 3}>
            {DELIVERY_OPTIONS.map(([d, l]) => (<option key={d} value={d}>{l}</option>))}
          </select>
          <p className="help">Desde que se acepta al creador.</p>
        </div>
      </div>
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
    </>
  );
}
