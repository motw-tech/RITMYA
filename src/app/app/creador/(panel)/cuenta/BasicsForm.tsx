"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { useUpload } from "@/components/app/creator/useUpload";
import { FileField } from "@/components/app/creator/FileField";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { COUNTRIES } from "@/lib/niches";
import type { Msg } from "@/lib/creator/result";
import { saveAccountBasics } from "./actions";

/**
 * Nombre, país y foto (#103). La foto se sube a media/avatars/<uid>/ y la acción recibe la ruta (no una URL): solo
 * se acepta un archivo de su carpeta. Las fotos que dejan de usarse se borran al guardar.
 */
export function BasicsForm({ userId, initial, disabled }: { userId: string; initial: { display_name: string; country: string; avatar_url: string | null }; disabled?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState(initial.display_name);
  const [country, setCountry] = useState(initial.country);
  const [preview, setPreview] = useState<string | null>(initial.avatar_url);
  /** undefined = sin cambios; null = quitar; string = nueva ruta subida. */
  const [avatarPath, setAvatarPath] = useState<string | null | undefined>(undefined);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const { upload, state, error } = useUpload("media");
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await saveAccountBasics({ display_name: name, country, avatar_path: avatarPath });
          setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "No se ha podido guardar." });
          if (r.ok) {
            setAvatarPath(undefined);
            router.refresh();
          }
        });
      }}
    >
      <div className="flex items-center gap-4">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Tu foto" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand/20 text-lg font-bold text-brand" aria-hidden>{initials || "V"}</span>
        )}
        <div className="space-y-1">
          <FileField
            label="Cambiar foto"
            placeholder=""
            accept="image/jpeg,image/png,image/webp,image/gif"
            file={null}
            className="btn-secondary cursor-pointer text-xs"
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
          {preview && <button type="button" className="vz-text-btn block text-xs text-dim hover:text-danger" onClick={() => { setPreview(null); setAvatarPath(null); }}>Quitar foto</button>}
          {(avatarPath !== undefined) && <p className="text-[11px] text-dim">Pulsa Guardar para aplicar el cambio.</p>}
          <FormMessage msg={error ? { ok: false, text: error } : null} className="text-xs" />
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`${id}-name`}>Nombre con el que te ven los artistas</label>
          <input id={`${id}-name`} className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-country`}>País</label>
          <select id={`${id}-country`} className="input" value={country} onChange={(e) => setCountry(e.target.value)}>
            {COUNTRIES.map(([c, l]) => (<option key={c} value={c}>{l}</option>))}
          </select>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending || disabled || state === "uploading"}>{pending ? "Guardando…" : "Guardar"}</button>
        <FormMessage msg={msg} />
      </div>
    </form>
  );
}
