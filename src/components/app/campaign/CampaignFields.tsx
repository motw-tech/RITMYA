"use client";
import { useState } from "react";
import type { Campaign } from "@/lib/database.types";
import { CAMPAIGN_LIMITS, DELIVERY_OPTIONS } from "@/lib/campaign-form";
import { formatMoney } from "@/lib/pricing";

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
  /** Saldo (o saldo libre) de la organización, para avisar si la bolsa lo supera. */
  balanceCents?: number;
  balanceLabel?: string;
}

function LimitedTextarea({ id, name, label, defaultValue, max, placeholder, rows = "min-h-32", help }: { id: string; name: string; label: string; defaultValue: string; max: number; placeholder?: string; rows?: string; help?: string }) {
  const [len, setLen] = useState(defaultValue.length);
  return (
    <div className="sm:col-span-2">
      <label className="label" htmlFor={id}>{label}</label>
      <textarea className={`input ${rows}`} id={id} name={name} defaultValue={defaultValue} maxLength={max} placeholder={placeholder} aria-describedby={`${id}-count`} onChange={(e) => setLen(e.target.value.length)} />
      <p id={`${id}-count`} className="help">{help ? `${help} · ` : ""}{len.toLocaleString("es-ES")} / {max.toLocaleString("es-ES")} caracteres</p>
    </div>
  );
}

export function CampaignFields({ v, budget }: { v?: Partial<Campaign>; budget: CampaignFieldsBudget }) {
  const [budgetEur, setBudgetEur] = useState(v?.budget_cents != null ? String(v.budget_cents / 100) : "");
  const budgetCents = budgetEur === "" ? null : Math.round(Number(budgetEur) * 100);
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="name">Nombre de la campaña</label>
        <input className="input" id="name" name="name" defaultValue={v?.name ?? ""} maxLength={CAMPAIGN_LIMITS.name} placeholder="Ej.: Lanzamiento «Una vuelta»" required />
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
      </div>
      <div>
        <label className="label" htmlFor="cover_url">Portada (URL de imagen o GIF)</label>
        <input className="input" id="cover_url" name="cover_url" defaultValue={v?.cover_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://…" inputMode="url" />
      </div>
      <div>
        <label className="label" htmlFor="cover_video_url">Vídeo de portada (URL mp4, opcional)</label>
        <input className="input" id="cover_video_url" name="cover_video_url" defaultValue={v?.cover_video_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://…/clip.mp4" inputMode="url" />
        <p className="help">10–12 s en bucle, sin sonido. Si lo pones, sustituye a la imagen en la página de la campaña.</p>
      </div>
      <div>
        <label className="label" htmlFor="material_url">Material (carpeta de Drive, Dropbox…)</label>
        <input className="input" id="material_url" name="material_url" defaultValue={v?.material_url ?? ""} maxLength={CAMPAIGN_LIMITS.url} placeholder="https://drive.google.com/…" inputMode="url" />
      </div>
      <LimitedTextarea id="brief" name="brief" label="Brief para los creadores" defaultValue={v?.brief ?? ""} max={CAMPAIGN_LIMITS.brief} placeholder="Qué tipo de vídeo, qué parte del sound usar, qué no hacer, hashtags, menciones…" />
      <div>
        <label className="label" htmlFor="budget_eur">Bolsa para creadores (€)</label>
        {budget.editable ? (
          <input className="input" id="budget_eur" name="budget_eur" type="number" step="1" min="0" value={budgetEur} onChange={(e) => setBudgetEur(e.target.value)} />
        ) : (
          <p className="py-2 text-sm font-medium">{v?.budget_cents != null ? formatMoney(v.budget_cents) : "Sin tope"}</p>
        )}
        <p className="help">{budget.note ?? "Va íntegra a creadores: cada vídeo aprobado descuenta exactamente su precio. El servicio de Viralizamos ya se cobró en el ingreso de la organización. Sin bolsa, el único límite es el saldo de la organización."}</p>
        {budget.spentCents != null && budget.spentCents > 0 && <p className="help">Ya gastado: {formatMoney(budget.spentCents)} (la bolsa no puede ser menor).</p>}
        {budget.editable && budgetCents != null && budget.balanceCents != null && budgetCents > budget.balanceCents && (
          <p className="help text-warn">La bolsa supera {budget.balanceLabel ?? "el saldo actual de la organización"} ({formatMoney(budget.balanceCents)}): los vídeos solo se podrán aprobar mientras haya saldo.</p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label" htmlFor="suggested_min_eur">Orientación mín. por vídeo (€)</label>
          <input className="input" id="suggested_min_eur" name="suggested_min_eur" type="number" step="1" min="0" defaultValue={v?.suggested_min_cents != null ? v.suggested_min_cents / 100 : ""} />
        </div>
        <div>
          <label className="label" htmlFor="suggested_max_eur">Orientación máx. por vídeo (€)</label>
          <input className="input" id="suggested_max_eur" name="suggested_max_eur" type="number" step="1" min="0" defaultValue={v?.suggested_max_cents != null ? v.suggested_max_cents / 100 : ""} />
          <p className="help">Solo informa al creador; él propone su precio.</p>
        </div>
      </div>
      <LimitedTextarea id="rules" name="rules" label="Reglas (una por línea)" defaultValue={v?.rules ?? ""} max={CAMPAIGN_LIMITS.rules} rows="min-h-20" placeholder={"Vídeo con tu cara\nUsar el sound completo sin cortar\nEtiquetar a @artista"} />
      <div className="grid grid-cols-1 gap-3 sm:col-span-2 sm:grid-cols-3">
        <div>
          <label className="label" htmlFor="max_creators">Máx. creadores</label>
          <input className="input" id="max_creators" name="max_creators" type="number" min="0" step="1" defaultValue={v?.max_creators ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="max_videos_per_creator">Máx. vídeos por creador</label>
          <input className="input" id="max_videos_per_creator" name="max_videos_per_creator" type="number" min="0" step="1" defaultValue={v?.max_videos_per_creator ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor="delivery_days">Plazo del primer vídeo</label>
          <select className="input" id="delivery_days" name="delivery_days" defaultValue={v?.delivery_days ?? 7}>
            {DELIVERY_OPTIONS.map(([d, l]) => (<option key={d} value={d}>{l}</option>))}
          </select>
          <p className="help">Desde que se acepta al creador.</p>
        </div>
      </div>
      <div>
        <label className="label" htmlFor="start_date">Inicio</label>
        <input className="input" id="start_date" name="start_date" type="date" defaultValue={v?.start_date ?? ""} />
      </div>
      <div>
        <label className="label" htmlFor="end_date">Fin</label>
        <input className="input" id="end_date" name="end_date" type="date" defaultValue={v?.end_date ?? ""} />
      </div>
    </>
  );
}
