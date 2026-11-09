import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import type { AdminCounts } from "@/lib/database.types";

/**
 * Contadores de la bandeja y del menú (función admin_counts): una sola consulta por petición, compartida por el
 * layout y la bandeja, así los números coinciden (#263). Si falla, devuelve null y se enseña «!» en vez de 0 (#171).
 */
export const getAdminCounts = cache(async (): Promise<AdminCounts | null> => {
  const { data, error } = await createAdminClient().rpc("admin_counts");
  if (error) {
    reportError("admin_counts", error);
    return null;
  }
  return data as unknown as AdminCounts;
});

/** Total de cosas que esperan una decisión del admin (el número de «Bandeja»), con los eventos en revisión (#422). */
export function inboxTotal(c: AdminCounts, eventsInReview = 0): number {
  return eventsInReview + c.pending_creators + c.links + c.applications + c.payouts_open + c.stats_pending + c.messages + c.videos_submitted + c.overdue + c.campaigns_pending + c.campaigns_review + c.change_requests + (c.budget_requests ?? 0) + c.publications_review + (c.bonus_unmeasured ?? 0) + c.invoices_overdue + c.emails_failed + c.approvals + (c.payment_incidents ?? 0);
}

/** Nombres visibles de creadores por id, en un Map (sin `.find` dentro de bucles) (#189). */
export async function creatorNames(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await createAdminClient().from("creators").select("user_id, display_name").in("user_id", unique);
  if (error) throw new Error(`No se han podido leer los nombres de los creadores: ${error.message}`);
  return new Map((data ?? []).map((c) => [c.user_id, c.display_name || "(sin nombre)"]));
}

/** Emails de Auth por id (función auth_users_by_ids, sin listar todos los usuarios). */
export async function authEmails(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map();
  const { data, error } = await createAdminClient().rpc("auth_users_by_ids", { p_ids: unique });
  if (error) throw new Error(`No se han podido leer los emails: ${error.message}`);
  return new Map((data ?? []).map((u) => [u.id, u.email ?? ""]));
}
