"use client";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { COUNTRIES } from "@/lib/niches";
import { GENDERS, MIN_AGE } from "@/lib/creator/demographics";
import type { Msg } from "@/lib/creator/result";
import { saveAccountBasics } from "./actions";

/** Último día de nacimiento con 18 años cumplidos: el selector no ofrece fechas de menores (el servidor lo vuelve a comprobar). */
const MAX_BIRTH = (() => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - MIN_AGE);
  return d.toISOString().slice(0, 10);
})();

/**
 * Nombre, país y foto (#103). La foto se sube a media/avatars/<uid>/ y la acción recibe la ruta (no una URL): solo
 * se acepta un archivo de su carpeta. Las fotos que dejan de usarse se borran al guardar. Ciudad, fecha de nacimiento y
 * género: reunión del 13/11/2026 (una vez guardados no se pueden dejar vacíos).
 *
 * Con `identity` (Cuenta en la web), la cabecera de la tarjeta Perfil: foto, nombre, cuenta y estado, con «Cambiar foto»
 * a la derecha. Sin ella (Editar perfil en la app), foto y «Cambiar foto». En la app los campos van en una columna.
 */
export function BasicsForm({ userId, initial, disabled, identity }: { userId: string; initial: { display_name: string; country: string; avatar_url: string | null; city: string; birth_date: string; gender: string }; disabled?: boolean; identity?: { sub: string; status?: { label: string; tone: "ok" | "review" | "danger" } } }) {
  const id = useId();
  const [name, setName] = useState(initial.display_name);
  const [country, setCountry] = useState(initial.country);
  const [city, setCity] = useState(initial.city);
  const [birthDate, setBirthDate] = useState(initial.birth_date);
  const [gender, setGender] = useState(initial.gender);
  const [preview, setPreview] = useState<string | null>(initial.avatar_url);
  /** undefined = sin cambios; null = quitar; string = nueva ruta subida. */
  const [avatarPath, setAvatarPath] = useState<string | null | undefined>(undefined);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, state, error } = useUpload("media");
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const size = identity ? "h-[46px] w-[46px] text-base" : "h-16 w-16 text-xl";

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
      disabled={disabled || state === "uploading"}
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
      {preview && !disabled && <button type="button" className="vz-text-btn text-xs text-muted hover:text-danger" onClick={() => { setPreview(null); setAvatarPath(null); }}>Quitar foto</button>}
      {avatarPath !== undefined && <p className="text-xs text-muted">Pulsa Guardar para aplicar el cambio.</p>}
      <FormMessage msg={error ? { ok: false, text: error } : null} className="text-xs" />
    </>
  );

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAccountBasics({ display_name: name, country, avatar_path: avatarPath, city, birth_date: birthDate, gender });
          setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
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
          <input id={`${id}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-city`}>Ciudad</label>
          <input id={`${id}-city`} className="input" value={city} onChange={(e) => setCity(e.target.value)} maxLength={80} autoComplete="address-level2" required={!!initial.city} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-birth`}>Fecha de nacimiento</label>
          <input id={`${id}-birth`} type="date" className="input" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} min="1900-01-01" max={MAX_BIRTH} autoComplete="bday" required={!!initial.birth_date} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-country`}>País</label>
          <select id={`${id}-country`} className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
        </div>
      </div>
      <fieldset>
        <legend className="label">Género</legend>
        <div className="flex flex-wrap gap-2">
          {GENDERS.map(([v, l]) => {
            const on = gender === v;
            return (
              <button key={v} type="button" className="vz-app-chip" data-on={on} aria-pressed={on} disabled={disabled} onClick={() => setGender(v)}>
                {l}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center gap-3 md:flex-row-reverse md:justify-start">
        <button className="vz-app-btn w-full md:w-auto md:!min-h-[42px] md:px-8" disabled={pending || disabled || state === "uploading"}>{pending ? "Guardando…" : "Guardar"}</button>
        <FormMessage msg={msg} />
      </div>
    </form>
  );
}
