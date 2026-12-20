"use client";
import { LEGAL_SECTIONS, type LegalContent, type LegalSectionId } from "@/lib/site-content";
import { Field, SaveBar, useSectionEditor } from "../_shared/editor";

const HOLDER: { key: keyof LegalContent; label: string; help?: string; type?: string; max: number }[] = [
  { key: "holder_name", label: "Razón social o nombre del titular", max: 120 },
  { key: "holder_nif", label: "NIF", max: 20 },
  { key: "holder_address", label: "Domicilio", max: 200 },
  { key: "holder_registry", label: "Datos registrales", help: "P. ej. “Registro Mercantil de Barcelona, tomo 1234, folio 56, hoja B-123456”.", max: 200 },
  { key: "holder_email", label: "Email del titular", help: "Vacío = se usa el email de contacto del menú.", type: "email", max: 80 },
  { key: "dpo_email", label: "Email del delegado de protección de datos (si lo hay)", type: "email", max: 80 },
];

export function LegalForm({ initial, hasDraft, version, defaults }: { initial: LegalContent; hasDraft: boolean; version: string; defaults: Record<LegalSectionId, string> }) {
  // En el editor cada sección muestra su texto actual (el guardado o el de por defecto) para poder retocarlo.
  const ed = useSectionEditor(
    "public.legal",
    { ...initial, sections: Object.fromEntries(LEGAL_SECTIONS.map((s) => [s.id, initial.sections[s.id] || defaults[s.id]])) as LegalContent["sections"] },
    {
      hasDraft,
      version,
      // Lo que coincide con el texto por defecto se guarda vacío: así sigue al día si mejora el texto por defecto.
      toPayload: (v) => ({ ...v, sections: Object.fromEntries(LEGAL_SECTIONS.map((s) => [s.id, v.sections[s.id].trim() === defaults[s.id].trim() ? "" : v.sections[s.id]])) }),
    },
  );
  const c = ed.value;
  const missing = HOLDER.slice(0, 4).filter((h) => !String(c[h.key] ?? "").trim());
  return (
    <div className="space-y-6">
      {missing.length > 0 && (
        <p className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn" role="status">
          Pendiente de completar: {missing.map((m) => m.label.toLowerCase()).join(", ")}. Mientras falten, esas líneas no se muestran en /legal (nunca se publican huecos ni corchetes). La LSSI y el RGPD exigen identificar al titular.
        </p>
      )}
      <fieldset className="card">
        <legend className="font-semibold">Datos del titular</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {HOLDER.map((h) => (
            <Field key={h.key} label={h.label} help={h.help}>
              {(p) => <input {...p} type={h.type ?? "text"} className="input" maxLength={h.max} value={String(c[h.key] ?? "")} onChange={(e) => ed.set((x) => ({ ...x, [h.key]: e.target.value }))} />}
            </Field>
          ))}
        </div>
        <p className="help mt-3">La fecha de “Última actualización” se pone sola al publicar (ahora: {c.updated_at}).</p>
        <p className="mt-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn" role="note">
          Esa fecha es la versión de los términos: al publicar, a creadores y artistas se les volverá a pedir que acepten los términos y la política de privacidad la próxima vez que entren en su panel. Para retoques sin cambios de fondo, agrúpalos en una sola publicación.
        </p>
      </fieldset>
      {LEGAL_SECTIONS.map((s) => (
        <fieldset key={s.id} className="card">
          <legend className="font-semibold">{s.title}</legend>
          <Field
            label="Texto"
            help="Párrafos separados por una línea en blanco; “- ” para listas, “### ” para subtítulos, **negrita** y [texto](/ruta) para enlaces. Variables: {titular}, {email}, {comision_servicio}, {comision_retirada}, {referidos_creador}, {referidos_creador_top} (referidos de creadores), {referidos_artista_1}, {referidos_artista_2}, {referidos_artista_3} (referidos de artistas), {referidos_creador_n}, {referidos_creador_desde}, {referidos_creador_campanas}, {referidos_creador_top_campanas}, {referidos_artista_meses_1}…{referidos_artista_meses_3} y {referidos_artista_desde_2}/{referidos_artista_desde_3} (tramos de referidos), {bonus_bolsa} (% del presupuesto para la bolsa de premios), {premio_1}, {premio_2}, {premio_3} (% de cada premio), {premio_minimo} (veces su media que tiene que hacer un vídeo para optar a premio), {cobro_minimo} (mínimo para pedir cobro, de Panel de creador), {cobro_anticipado_minimo} (mínimo del cobro anticipado) y {comision_banco} (€ por cobro a un banco que no es Revolut). No se admite HTML."
          >
            {(p) => <textarea {...p} className="input min-h-64 font-mono text-xs" value={c.sections[s.id]} onChange={(e) => ed.set((x) => ({ ...x, sections: { ...x.sections, [s.id]: e.target.value } }))} />}
          </Field>
          {c.sections[s.id].trim() !== defaults[s.id].trim() && (
            <button type="button" className="btn-ghost mt-2 text-xs" onClick={() => ed.set((x) => ({ ...x, sections: { ...x.sections, [s.id]: defaults[s.id] } }))}>
              Volver al texto por defecto
            </button>
          )}
        </fieldset>
      ))}
      <p className="help">Los textos por defecto describen cómo funciona hoy la plataforma. Revísalos con tu asesor legal antes de publicar.</p>
      <SaveBar ed={ed} previewPath="/legal" />
    </div>
  );
}
