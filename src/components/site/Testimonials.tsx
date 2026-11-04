"use client";
import { useState } from "react";
import type { TestimonialItem } from "@/lib/site-content";

export function Testimonials({ items }: { items: TestimonialItem[] }) {
  const [start, setStart] = useState(0);
  const perPage = 3;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const page = Math.floor(start / perPage);
  const visible = items.slice(start, start + perPage);
  return (
    <div>
      <ul className="grid gap-6 md:grid-cols-3" aria-live="polite">
        {visible.map((t, i) => (
          <li key={`${t.name}-${start + i}`} className="card flex flex-col" data-reveal data-reveal-delay={String(i * 120)}>
            <p className="flex-1 text-base leading-relaxed">“{t.quote}”</p>
            <div className="mt-5 flex items-center gap-3">
              <span className="font-display flex h-10 w-10 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-ink" aria-hidden>
                {t.name.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <p className="text-sm font-semibold">{t.name}</p>
                <p className="text-xs text-muted">
                  {t.role}
                  {t.handle ? ` · ${t.handle}` : ""}
                </p>
              </div>
            </div>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3">
          <button type="button" className="btn-secondary px-3" aria-label="Testimonios anteriores" onClick={() => setStart((s) => Math.max(0, s - perPage))} disabled={page === 0}>
            ←
          </button>
          <span className="text-xs text-muted">
            {page + 1} / {pages}
          </span>
          <button type="button" className="btn-secondary px-3" aria-label="Más testimonios" onClick={() => setStart((s) => Math.min((pages - 1) * perPage, s + perPage))} disabled={page === pages - 1}>
            →
          </button>
        </div>
      )}
    </div>
  );
}
