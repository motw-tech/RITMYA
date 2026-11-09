import type { AccountStatus, EarningKind, LinkStatus, MemberStatus, PayoutStatus, ReviewStatus, StatsStatus } from "@/lib/database.types";

/**
 * Etiquetas del admin (#268): escritas para quien gestiona, no para el creador («Esperando tu factura» es del
 * panel del creador). Sin "server-only": las usan también los formularios de cliente.
 */
export const adminPayoutStatusLabel: Record<PayoutStatus, string> = {
  requested: "Pedido · falta la factura",
  invoice_received: "Factura recibida · por pagar",
  paid: "Pagado",
  rejected: "Rechazado",
};

/** Estado del cobro para el admin: los de PayPal (particulares, sin factura) están directamente por pagar. */
export function adminPayoutStatusText(p: { status: PayoutStatus; method?: string | null }): string {
  return p.method === "paypal" && p.status === "requested" ? "Pedido · por pagar por PayPal" : adminPayoutStatusLabel[p.status];
}

export const reviewStatusLabel: Record<ReviewStatus, string> = {
  incomplete: "Perfil incompleto",
  pending: "Pendiente de revisión",
  approved: "Aprobado",
  rejected: "Rechazado",
  suspended: "Oculto a artistas",
};

export const memberStatusLabel: Record<MemberStatus, string> = { invited: "Invitado (no ha entrado)", active: "Activo", removed: "Quitado" };
export const linkStatusLabel: Record<LinkStatus, string> = { pending: "Sin verificar", linked: "Vinculada", rejected: "Vinculación rechazada", unlinked: "Desvinculada por el creador" };
export const statsStatusLabel: Record<StatsStatus, string> = { pending: "Pendiente", reviewed: "Revisada", rejected: "Rechazada" };
export const accountStatusLabel: Record<AccountStatus, string> = { active: "Activa", suspended: "Acceso bloqueado" };

/** Tipo de movimiento visto por el admin: los ajustes dicen si añaden o retiran dinero (igual en todas las pantallas). */
export function adminEarningKindLabel(e: { kind: EarningKind; amount_cents: number }): string {
  switch (e.kind) {
    case "adjustment":
      return e.amount_cents >= 0 ? "Ajuste: añadido por admin" : "Ajuste: retirado por admin";
    case "video":
      return "Vídeo aprobado";
    case "bonus":
      return "Premio o bonus";
    case "referral":
      return "Comisión de referido";
  }
}

/** «hace 3 días», «hace 5 h»: cuánto lleva algo esperando (bandeja). */
export function waitingFor(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "";
  const ms = now - new Date(iso).getTime();
  if (ms < 0) return "";
  const h = Math.floor(ms / 3_600_000);
  if (h < 1) return "hace menos de 1 h";
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} días`;
}

/** Fecha/hora ISO de hace `days` días (filtros de la bandeja). */
export function isoDaysAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

/** ¿Lleva más de `days` días? */
export function olderThanDays(iso: string | null | undefined, days: number): boolean {
  return !!iso && Date.now() - new Date(iso).getTime() > days * 86_400_000;
}
