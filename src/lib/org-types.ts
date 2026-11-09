import type { CampaignStatus, MemberRole, OrgType } from "@/lib/database.types";

/** Constantes compartidas cliente/servidor para organizaciones y campañas. */
export const ORG_TYPES: { value: OrgType; label: string }[] = [
  { value: "artist", label: "Artista" },
  { value: "label", label: "Sello" },
  { value: "distributor", label: "Distribuidora" },
  { value: "manager", label: "Management" },
  { value: "brand", label: "Marca" },
];
export const orgTypeLabel = (t: string) => ORG_TYPES.find((x) => x.value === t)?.label ?? t;

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: string; light: string; hint: string }> = {
  draft: { label: "Borrador", tone: "bg-white/10 text-white/70", light: "bg-border text-muted", hint: "Ritmya la está preparando." },
  pending_review: { label: "En revisión", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn", hint: "La ha propuesto la organización y Ritmya la está revisando. Los creadores aún no la ven." },
  pending_approval: { label: "Esperando aprobación", tone: "bg-warn/15 text-warn", light: "bg-warn/15 text-warn", hint: "La organización debe revisar el brief y aprobarla." },
  approved: { label: "Aprobada", tone: "bg-ok/15 text-ok", light: "bg-ok/15 text-ok", hint: "Los creadores ya pueden apuntarse." },
  active: { label: "En marcha", tone: "bg-brand/15 text-brand", light: "bg-brand-soft text-brand", hint: "Publicada: los creadores pueden apuntarse y subir vídeos." },
  paused: { label: "Pausada", tone: "bg-white/10 text-white/75", light: "bg-border text-muted", hint: "No entran creadores, no se suben vídeos ni se aprueban." },
  finished: { label: "Terminada", tone: "bg-white/10 text-white/70", light: "bg-border text-muted", hint: "Campaña cerrada." },
  cancelled: { label: "Cancelada", tone: "bg-danger/15 text-danger", light: "bg-danger/15 text-danger", hint: "Cancelada por la organización o por Ritmya." },
};
export const CAMPAIGN_STATUSES = Object.keys(CAMPAIGN_STATUS) as CampaignStatus[];

/** Campañas "abiertas" para la organización (en filtros y recuentos). */
export const OPEN_CAMPAIGN_STATES: CampaignStatus[] = ["pending_review", "pending_approval", "approved", "active", "paused"];

export const MEMBER_ROLE_LABEL: Record<MemberRole, string> = { owner: "Responsable", member: "Miembro" };
