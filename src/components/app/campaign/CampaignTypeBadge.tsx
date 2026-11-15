import { Icon } from "@/components/app/icons";
import { campaignServices, contentTypeInfo, SERVICE_INFO, SERVICE_KEYS } from "@/lib/campaign-services";
import { campaignFormats, FORMAT_INFO } from "@/lib/campaign-formats";

/**
 * Tipo de campaña con su icono (trend de fotos, de baile, lipsync u otro). `tone`: clases de color de la etiqueta
 * (por defecto, la del panel oscuro).
 */
export function CampaignTypeBadge({ type, tone = "bg-foreground/[0.07] text-foreground/80", size = 12 }: { type: string | null | undefined; tone?: string; size?: number }) {
  const t = contentTypeInfo(type);
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
      <Icon name={t.icon} size={size} /> {t.label}
    </span>
  );
}

/**
 * Formatos de la campaña (13/11/2026): una etiqueta por formato (fotos, lip sync, baile). Las campañas anteriores sin
 * formatos enseñan su tipo, como antes.
 */
export function CampaignFormatBadges({ c, tone = "bg-foreground/[0.07] text-foreground/80", size = 12 }: { c: { formats?: string[] | null; content_type?: string | null }; tone?: string; size?: number }) {
  const list = campaignFormats(c);
  if (!list.length) return <CampaignTypeBadge type={c.content_type} tone={tone} size={size} />;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {list.map((f) => (
        <span key={f} className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>
          <Icon name={FORMAT_INFO[f].icon} size={size} /> {FORMAT_INFO[f].label}
        </span>
      ))}
    </span>
  );
}

/** Servicios de Ritmya contratados en la campaña («Ritmya elige los creadores»…), o nada si no hay ninguno. */
export function CampaignServiceBadges({ c, tone = "bg-brand/15 text-brand" }: { c: { selection_mode?: string | null; review_mode?: string | null; trend_by_ritmya?: boolean | null }; tone?: string }) {
  const chosen = campaignServices(c);
  const keys = SERVICE_KEYS.filter((k) => chosen[k]);
  if (!keys.length) return null;
  return (
    <>
      {keys.map((k) => (
        <span key={k} className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{SERVICE_INFO[k].short}</span>
      ))}
    </>
  );
}
