"use client";
import { useActionState } from "react";
import type { HeroContent } from "@/lib/config";
import { saveHero, type HeroState } from "../_shared/portada-actions";

export function HeroForm({ initial }: { initial: HeroContent }) {
  const [state, action, pending] = useActionState(saveHero, {} as HeroState);
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label">Texto pequeño superior</label>
        <input name="eyebrow" className="input" defaultValue={initial.eyebrow} placeholder="Marketplace de creadores para artistas y marcas" />
        <p className="help">Si hay cifras en “Contenido de la landing”, se muestra la píldora de creadores en su lugar.</p>
      </div>
      <div>
        <label className="label">Titular, primera línea</label>
        <input name="title" className="input" defaultValue={initial.title} required />
      </div>
      <div>
        <label className="label">Cada cuántos segundos cambia la palabra</label>
        <input name="word_interval_ms" type="number" min={1000} max={15000} step={100} className="input" defaultValue={initial.word_interval_ms} />
        <p className="help">En milisegundos (2600 = 2,6 s).</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Segunda línea (en color): una frase por línea; van rotando</label>
        <textarea name="words" className="input min-h-28" defaultValue={initial.words.join("\n")} required />
        <p className="help">Si solo pones una, se queda fija sin animación.</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Párrafo</label>
        <textarea name="subtitle" className="input min-h-20" defaultValue={initial.subtitle} />
      </div>
      <div>
        <label className="label">Botón principal, texto</label>
        <input name="primary_label" className="input" defaultValue={initial.primary_label} required />
      </div>
      <div>
        <label className="label">Botón principal, enlace</label>
        <input name="primary_href" className="input" defaultValue={initial.primary_href} required />
      </div>
      <div>
        <label className="label">Botón secundario, texto</label>
        <input name="secondary_label" className="input" defaultValue={initial.secondary_label} />
        <p className="help">Vacío = no se muestra.</p>
      </div>
      <div>
        <label className="label">Botón secundario, enlace</label>
        <input name="secondary_href" className="input" defaultValue={initial.secondary_href} />
      </div>
      <div>
        <label className="label">Segundos entre vídeos del móvil</label>
        <input name="phone_interval_ms" type="number" min={2000} max={30000} step={500} className="input" defaultValue={initial.phone_interval_ms} />
        <p className="help">En milisegundos (6500 = 6,5 s).</p>
      </div>
      <div className="flex items-end gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar hero"}</button>
        {state.error && <p className="text-sm text-danger">{state.error}</p>}
        {state.ok && <p className="text-sm text-ok">Guardado. Ya se ve en la home.</p>}
      </div>
    </form>
  );
}
