"use client";
import { useId, useState, type ReactNode } from "react";

/**
 * Pestañas «Influencers / Artistas» de «Cómo funciona, paso a paso» en la home (auditoría de Joan, 05/12/2026): cada una
 * con sus pasos. Sin JavaScript se ve la primera (los pasos van renderizados en el servidor como `children`).
 */
export function StepTabs({ tabs }: { tabs: { label: string; content: ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  return (
    <div>
      <div role="tablist" aria-label="Para quién" className="mb-10 inline-flex rounded-full border border-[var(--rule)] p-1" data-reveal>
        {tabs.map((t, i) => (
          <button
            key={t.label}
            type="button"
            role="tab"
            id={`${id}-tab-${i}`}
            aria-selected={active === i}
            aria-controls={`${id}-panel-${i}`}
            tabIndex={active === i ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              const next = (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
              setActive(next);
              document.getElementById(`${id}-tab-${next}`)?.focus();
            }}
            className={`rounded-full px-5 py-2 text-[15px] font-semibold transition ${active === i ? "bg-foreground text-[var(--background)]" : "text-foreground/75 hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => (
        <div key={t.label} role="tabpanel" id={`${id}-panel-${i}`} aria-labelledby={`${id}-tab-${i}`} hidden={active !== i}>
          {t.content}
        </div>
      ))}
    </div>
  );
}
