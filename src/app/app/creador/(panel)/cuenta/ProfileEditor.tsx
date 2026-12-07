"use client";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { FieldError, fieldA11y } from "@/components/app/creator/FieldError";
import { ArtistPicker } from "@/components/app/creator/ArtistPicker";
import { clampEur } from "@/components/app/creator/PriceSlider";
import { COUNTRIES, LANGS, MAX_FAVORITE_ARTISTS, MAX_NICHES, NICHES, knownArtists, knownNiches } from "@/lib/niches";
import { AUDIENCE_COUNTRIES, creatorPricing, type PricedAccount, type PricingParams } from "@/lib/pricing";
import { GENDERS, MIN_AGE } from "@/lib/creator/demographics";
import type { Msg } from "@/lib/creator/result";
import { saveCreatorProfile } from "./actions";

/** Último día de nacimiento con 18 años cumplidos: el selector no ofrece fechas de menores (el servidor lo vuelve a comprobar). */
const MAX_BIRTH = (() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - MIN_AGE);
  return d.toISOString().slice(0, 10);
})();

export type ProfileEditorInitial = {
  display_name: string;
  country: string;
  avatar_url: string | null;
  city: string;
  birth_date: string;
  gender: string;
  niches: string[];
  favorite_artists: string[];
  content_language: string;
  audience_country: string;
};

/**
 * Perfil del creador en Cuenta con un solo «Guardar» (C13 de la auditoría de Joan, 06/12/2026; antes, BasicsForm y
 * ProfileForm con un botón cada uno). Datos (nombre, ciudad, fecha de nacimiento, país, género y foto, #103) y perfil de
 * creador (sonidos, artistas, idioma y audiencia, #112, #115). El precio por vídeo no se escribe: sale de creatorPricing,
 * la misma función que usa el servidor. Lo que puede pedir por vídeo se enseña una sola vez, en «TikTok y precios»
 * (AppAccountHeader): aquí ya no se repite.
 *
 * Todos los errores se marcan a la vez, cada uno debajo de su campo (C12). Los artistas, de la lista o escritos (C15).
 *
 * Con `identity` (Cuenta en la web), la cabecera de la tarjeta Perfil: foto, nombre, cuenta y estado, con «Cambiar foto»
 * a la derecha. Sin ella (Editar perfil en la app), foto y «Cambiar foto».
 */
export function ProfileEditor({ userId, initial, params, accounts, priceCents, overrideCents = null, reviewStatus, disabled, identity }: {
  userId: string;
  initial: ProfileEditorInitial;
  params: PricingParams;
  accounts: PricedAccount[];
  priceCents: number | null;
  overrideCents?: number | null;
  reviewStatus: string;
  disabled?: boolean;
  identity?: { sub: string; status?: { label: string; tone: "ok" | "review" | "danger" } };
}) {
  const id = useId();
  const [name, setName] = useState(initial.display_name);
  const [country, setCountry] = useState(initial.country);
  const [city, setCity] = useState(initial.city);
  const [birthDate, setBirthDate] = useState(initial.birth_date);
  const [gender, setGender] = useState(initial.gender);
  const [preview, setPreview] = useState<string | null>(initial.avatar_url);
  /** undefined = sin cambios; null = quitar; string = nueva ruta subida. */
  const [avatarPath, setAvatarPath] = useState<string | null | undefined>(undefined);
  const [niches, setNiches] = useState<string[]>(knownNiches(initial.niches));
  const [artists, setArtists] = useState<string[]>(knownArtists(initial.favorite_artists));
  const [lang, setLang] = useState(initial.content_language);
  const [audience, setAudience] = useState(initial.audience_country);
  const [msg, setMsg] = useState<Msg>(null);
  const [errors, setErrors] = useState<Record<string, string> | null>(null);
  const [pending, start] = useTransition();
  const { upload, state, error } = useUpload("media");
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const size = identity ? "h-[46px] w-[46px] text-base" : "h-16 w-16 text-xl";
  const pricing = creatorPricing(accounts, audience, params, overrideCents);
  const ref = pricing.manual ? { cents: pricing.manual } : pricing.confirmed ?? pricing.estimated;
  const price = ref ? ref.cents / 100 : priceCents ? priceCents / 100 : pricing.bounds.min;
  // Suspendido o rechazado definitivamente (D1-1): no puede guardar ni reenviar.
  const locked = disabled || reviewStatus === "suspended" || reviewStatus === "rejected_final";
  const errId = (k: string) => `${id}-${k}-err`;
  const a11y = (k: string) => fieldA11y(errors, k, errId(k));

  const avatar = preview ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={preview} alt="Tu foto" className={`${size} shrink-0 rounded-full object-cover`} />
  ) : (
    <span className={`vz-app-dark flex ${size} shrink-0 items-center justify-center !rounded-full font-extrabold`} aria-hidden>{initials || "V"}</span>
  );
  const changePhoto = (
    <FileField
      label="Cambiar foto"
      placeholder=""
      accept="image/jpeg,image/png,image/webp,image/gif"
      file={null}
      className="vz-app-btn-ghost vz-app-btn-sm cursor-pointer !text-[14px]"
      disabled={locked || state === "uploading"}
      onFile={async (f) => {
        if (!f) return;
        const up = await upload(f, `avatars/${userId}`, { maxMb: 5, accept: /^image\/(jpeg|png|webp|gif)$/, acceptText: "Sube una imagen jpg, png, webp o gif." });
        if (up?.publicUrl) {
          setPreview(up.publicUrl);
          setAvatarPath(up.path);
        }
      }}
    >
      <Icon name="upload" size={14} /> {state === "uploading" ? "Subiendo…" : "Cambiar foto"}
    </FileField>
  );
  const photoNotes = (
    <>
      {preview && !locked && <button type="button" className="vz-text-btn text-xs text-muted hover:text-danger" onClick={() => { setPreview(null); setAvatarPath(null); }}>Quitar foto</button>}
      {avatarPath !== undefined && <p className="text-xs text-muted">Pulsa Guardar para aplicar el cambio.</p>}
      <FormMessage msg={error ? { ok: false, text: error } : errors?.avatar ? { ok: false, text: errors.avatar } : null} className="text-xs" />
    </>
  );

  return (
    <form
      className="space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveCreatorProfile({
            display_name: name,
            country,
            avatar_path: avatarPath,
            city,
            birth_date: birthDate,
            gender,
            niches,
            favorite_artists: artists,
            content_language: lang,
            audience_country: audience,
            price_eur: clampEur(price, pricing.bounds.min, pricing.bounds.max),
          });
          setErrors(r.ok ? null : (r.fieldErrors ?? (r.field ? { [r.field]: r.error ?? "Revisa este dato." } : null)));
          setMsg(r.ok ? { ok: true, text: r.data?.submitted ? "Guardado y enviado a revisión de nuevo." : "Guardado." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
          if (r.ok) setAvatarPath(undefined);
        });
      }}
    >
      {identity ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            {avatar}
            <div className="min-w-0 flex-1">
              <p className="truncate text-[17px] font-extrabold leading-tight tracking-tight">{name || "Tu nombre"}</p>
              <p className="truncate text-[13px] text-muted">{identity.sub}</p>
            </div>
            <div className="flex items-center gap-2">
              {identity.status && <span className={`vz-app-tag vz-app-tag-${identity.status.tone}`}>{identity.status.label}</span>}
              {changePhoto}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1">{photoNotes}</div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          {avatar}
          <div className="flex flex-col items-start gap-1">
            {changePhoto}
            {photoNotes}
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3 md:gap-3">
        <div>
          <label className="label" htmlFor={`${id}-name`}>Nombre que ven los artistas</label>
          <input id={`${id}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required {...a11y("display_name")} />
          <FieldError id={errId("display_name")} text={errors?.display_name} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-city`}>Ciudad</label>
          <input id={`${id}-city`} className="input" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} autoComplete="address-level2" required={!!initial.city} {...a11y("city")} />
          <FieldError id={errId("city")} text={errors?.city} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-birth`}>Fecha de nacimiento</label>
          <input id={`${id}-birth`} type="date" className="input" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} min="1900-01-01" max={MAX_BIRTH} autoComplete="bday" required={!!initial.birth_date} {...a11y("birth_date")} />
          <FieldError id={errId("birth_date")} text={errors?.birth_date} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-country`}>País</label>
          <select id={`${id}-country`} className="input" value={country} onChange={(e) => setCountry(e.target.value)} {...a11y("country")}>
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
          <FieldError id={errId("country")} text={errors?.country} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-lang`}>Idioma de tu contenido</label>
          <select id={`${id}-lang`} className="input" value={lang} onChange={(e) => setLang(e.target.value)} {...a11y("content_language")}>
            {LANGS.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
          <FieldError id={errId("content_language")} text={errors?.content_language} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-aud`}>Tu audiencia es sobre todo de</label>
          <select id={`${id}-aud`} className="input" value={audience} onChange={(e) => setAudience(e.target.value)} {...a11y("audience_country")}>
            {AUDIENCE_COUNTRIES.map(([v, l]) => (<option key={v} value={v}>{l}</option>))}
          </select>
          <FieldError id={errId("audience_country")} text={errors?.audience_country} />
        </div>
      </div>
      <fieldset disabled={locked}>
        <legend className="label">Género</legend>
        <div className="flex flex-wrap gap-2">
          {GENDERS.map(([v, l]) => {
            const on = gender === v;
            return (
              <button key={v} type="button" className="vz-app-chip" data-on={on} aria-pressed={on} onClick={() => setGender(v)}>
                {l}
              </button>
            );
          })}
        </div>
        <FieldError id={errId("gender")} text={errors?.gender} />
      </fieldset>
      <fieldset disabled={locked}>
        <legend className="label flex w-full items-center justify-between"><span>Sonidos que usas · máx. {MAX_NICHES}</span><span className={`float-right ml-2 text-xs font-normal ${niches.length >= MAX_NICHES ? "text-brand-ink" : "text-muted"}`}>{niches.length}/{MAX_NICHES}</span></legend>
        <div className="flex flex-wrap gap-2">
          {NICHES.map(([v, l]) => {
            const on = niches.includes(v);
            return (
              <button key={v} type="button" className="vz-app-chip" data-on={on} aria-pressed={on} disabled={!on && niches.length >= MAX_NICHES} onClick={() => setNiches((xs) => (on ? xs.filter((x) => x !== v) : xs.length < MAX_NICHES ? [...xs, v] : xs))}>
                {l}
              </button>
            );
          })}
        </div>
        <FieldError id={errId("niches")} text={errors?.niches} />
      </fieldset>
      <div>
        <ArtistPicker legend="Artistas que sueles usar" value={artists} max={MAX_FAVORITE_ARTISTS} onChange={setArtists} disabled={locked} />
        <FieldError id={errId("favorite_artists")} text={errors?.favorite_artists} />
      </div>
      <div className="flex flex-wrap items-center gap-3 md:flex-row-reverse md:justify-start">
        <button className="vz-app-btn w-full md:w-auto md:!min-h-[42px] md:px-8" disabled={pending || locked || state === "uploading" || niches.length === 0 || artists.length === 0}>
          {pending ? "Guardando…" : reviewStatus === "rejected" ? "Guardar y reenviar a revisión" : "Guardar"}
        </button>
        <FormMessage msg={msg} />
      </div>
    </form>
  );
}
