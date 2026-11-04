"use client";
import type { PageMeta, PageSlug, PagesContent } from "@/lib/site-content";
import { Counter, Field, SaveBar, useSectionEditor } from "../_shared/editor";

export interface PageInfo {
  slug: PageSlug;
  name: string;
  path: string;
  /** La home edita su cabecera en 1 · Hero: aquí solo SEO. */
  seoOnly?: boolean;
}

const EMPTY: PageMeta = { seo_title: "", seo_description: "", eyebrow: "", title: "", intro: "" };

export function PagesForm({ initial, hasDraft, version, pages }: { initial: PagesContent; hasDraft: boolean; version: string; pages: PageInfo[] }) {
  const ed = useSectionEditor("public.pages", Object.fromEntries(pages.map((p) => [p.slug, { ...EMPTY, ...(initial[p.slug] ?? {}) }])) as Record<PageSlug, PageMeta>, {
    hasDraft,
    version,
    // Solo se guardan los campos rellenos: lo vacío usa el texto por defecto de la página.
    toPayload: (v) => Object.fromEntries(Object.entries(v).map(([slug, m]) => [slug, Object.fromEntries(Object.entries(m).filter(([, x]) => String(x).trim()))])),
  });
  const set = (slug: PageSlug, k: keyof PageMeta, value: string) => ed.set((x) => ({ ...x, [slug]: { ...x[slug], [k]: value } }));
  return (
    <div className="space-y-4">
      <p className="help">Los campos vacíos usan el texto por defecto de cada página. El título SEO aparece en la pestaña y en Google (se añade “· nombre del sitio”); la descripción, bajo el título en Google y al compartir.</p>
      {pages.map((pg) => {
        const m = ed.value[pg.slug];
        return (
          <details key={pg.slug} className="card" open={pg.slug === "home"}>
            <summary className="cursor-pointer font-semibold">
              {pg.name} <span className="font-mono text-xs text-muted">{pg.path}</span>
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label={<>Título SEO <Counter value={m.seo_title} max={70} recommended={60} /></>}>{(p) => <input {...p} className="input" maxLength={70} value={m.seo_title} onChange={(e) => set(pg.slug, "seo_title", e.target.value)} />}</Field>
              <Field label={<>Descripción SEO <Counter value={m.seo_description} max={170} recommended={155} /></>}>
                {(p) => <textarea {...p} className="input min-h-16" maxLength={170} value={m.seo_description} onChange={(e) => set(pg.slug, "seo_description", e.target.value)} />}
              </Field>
              {!pg.seoOnly && (
                <>
                  <Field label="Texto pequeño de la cabecera">{(p) => <input {...p} className="input" maxLength={60} value={m.eyebrow} onChange={(e) => set(pg.slug, "eyebrow", e.target.value)} />}</Field>
                  <Field label="Titular de la cabecera">{(p) => <input {...p} className="input" maxLength={140} value={m.title} onChange={(e) => set(pg.slug, "title", e.target.value)} />}</Field>
                  <Field className="sm:col-span-2" label="Introducción de la cabecera">{(p) => <textarea {...p} className="input min-h-16" maxLength={400} value={m.intro} onChange={(e) => set(pg.slug, "intro", e.target.value)} />}</Field>
                </>
              )}
              <a href={pg.path} target="_blank" rel="noopener" className="btn-ghost w-fit text-xs">
                Ver la página ↗
              </a>
            </div>
          </details>
        );
      })}
      <SaveBar ed={ed} previewPath="/" />
    </div>
  );
}
