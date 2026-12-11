"use client";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { formatMoney } from "@/lib/pricing";
import { formatLabel } from "@/lib/campaign-formats";
import { targetGenderLabel } from "@/lib/campaign-target";
import { ARTIST_SERVICE_OPTIONS, choiceForOption, serviceFeesCents, type ArtistServiceOption, type ServicePrices } from "@/lib/campaign-services";

/** Lo que se ha escrito en el formulario hasta ahora, leído de sus campos (solo para enseñarlo). */
interface Values {
  name: string;
  artist: string;
  song: string;
  cover: string;
  formats: string;
  hashtags: string;
  gender: string;
  cities: string;
  budget: string;
  svc: string;
  start: string;
  delivery: string;
}

/** Valor de un campo del formulario por su nombre (de un grupo de radios, el marcado). Vale aunque esté desactivado. */
function field(form: HTMLFormElement, name: string): string {
  const el = form.querySelector<HTMLInputElement>(`[name="${name}"]:not([type="radio"]), [name="${name}"][type="radio"]:checked`);
  return (el?.value ?? "").trim();
}

function readValues(form: HTMLFormElement): Values {
  return {
    name: field(form, "name"),
    artist: field(form, "artist_name"),
    song: field(form, "song_title"),
    cover: field(form, "cover_url"),
    formats: field(form, "formats"),
    hashtags: field(form, "hashtags"),
    gender: field(form, "target_gender"),
    cities: field(form, "target_cities"),
    budget: field(form, "budget_eur"),
    svc: field(form, "svc_option"),
    start: field(form, "start_date"),
    delivery: field(form, "delivery_days"),
  };
}

const SAME = (a: Values | null, b: Values) => a != null && (Object.keys(b) as (keyof Values)[]).every((k) => a[k] === b[k]);

/**
 * Sigue los valores del formulario: lo que se escribe (input/change) y los campos ocultos que cambian al elegir
 * (formatos, hashtags, portada…), que React actualiza en el atributo `value`.
 */
function useFormValues(formRef: RefObject<HTMLFormElement | null>): Values | null {
  const [values, setValues] = useState<Values | null>(null);
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    const refresh = () => {
      const next = readValues(form);
      setValues((cur) => (SAME(cur, next) ? cur : next));
    };
    const frame = requestAnimationFrame(refresh);
    const observer = new MutationObserver(refresh);
    observer.observe(form, { subtree: true, attributes: true, attributeFilter: ["value"] });
    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      form.removeEventListener("input", refresh);
      form.removeEventListener("change", refresh);
    };
  }, [formRef]);
  return values;
}

const SERVICE_LABEL: Record<ArtistServiceOption, string> = {
  none: "Sin servicios",
  ...(Object.fromEntries(ARTIST_SERVICE_OPTIONS.map((o) => [o.key, o.label.split(":")[0]])) as Record<Exclude<ArtistServiceOption, "none">, string>),
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-2.5 text-[13px]">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className="min-w-0 break-words text-right font-semibold">{children}</dd>
    </div>
  );
}

/**
 * Resumen de la campaña de la web de escritorio (columna derecha del asistente, especificación de RITMYA). Solo
 * enseña lo que hay escrito en el formulario; la cuota de servicios es la misma que enseña el formulario en el paso 3.
 */
export function CampaignSummary({ formRef, prices, showFee }: { formRef: RefObject<HTMLFormElement | null>; prices?: ServicePrices; showFee: boolean }) {
  const v = useFormValues(formRef);
  if (!v) return null;
  const formats = v.formats.split(",").map(formatLabel).filter(Boolean);
  const budgetCents = v.budget === "" || Number.isNaN(Number(v.budget)) ? null : Math.round(Number(v.budget) * 100);
  const svc = (v.svc in SERVICE_LABEL ? v.svc : "none") as ArtistServiceOption;
  const fee = showFee && prices && svc !== "none" ? serviceFeesCents(prices, choiceForOption(svc), budgetCents).total : 0;
  const cities = v.cities.split(",").filter(Boolean);
  const byline = [v.artist, v.song].filter(Boolean).join(" · ");
  return (
    <div className="vz-app-card px-5 py-5">
      <p className="vz-app-kicker vz-app-kicker-muted">Resumen</p>
      <div className="mt-3 flex items-center gap-3">
        {v.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={v.cover} alt="" loading="lazy" decoding="async" className="h-14 w-14 shrink-0 rounded-xl border border-border object-cover" />
        ) : (
          <span className="vz-app-cover h-14 w-14 shrink-0 rounded-xl" aria-hidden="true" />
        )}
        <div className="min-w-0">
          <p className="truncate text-[15px] font-extrabold">{v.name || "Sin nombre todavía"}</p>
          {byline && <p className="truncate text-[13px] text-muted">{byline}</p>}
        </div>
      </div>
      <dl className="mt-4 divide-y divide-border border-t border-border">
        <Row label="Formatos">{formats.length ? formats.join(" · ") : "—"}</Row>
        <Row label="Hashtags">{v.hashtags || "Ninguno"}</Row>
        <Row label="Quién participa">{targetGenderLabel(v.gender)}{cities.length ? ` · ${cities.join(", ")}` : ""}</Row>
        <Row label="Presupuesto">{budgetCents != null && budgetCents > 0 ? formatMoney(budgetCents) : "—"}</Row>
        <Row label="Servicio">{SERVICE_LABEL[svc]}{fee > 0 ? ` · ${formatMoney(fee)}` : ""}</Row>
        <Row label="Fechas">
          {v.start ? `Empieza el ${v.start.split("-").reverse().join("/")}. ` : ""}Dura un mes desde que se publica · {v.delivery || "3"} días para entregar el vídeo
        </Row>
      </dl>
      <p className="mt-4 text-xs text-muted">Ritmya la revisa antes de publicarla. Los creadores no la ven hasta entonces.</p>
    </div>
  );
}
