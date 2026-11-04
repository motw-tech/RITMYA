import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { reportError, toJson } from "@/lib/db";
import type { PaymentNotification, ProviderId } from "@/lib/payments/types";

/**
 * Aplica una notificación de pago ya verificada (firma correcta): complete_payment_order registra el ingreso y su
 * comisión de servicio en una transacción, idempotente por pedido. `retry` = error transitorio (la pasarela debe
 * reintentar); los errores de negocio (pedido desconocido, importe distinto) no se reintentan.
 */
export async function completePayment(provider: ProviderId, n: PaymentNotification): Promise<{ ok: boolean; retry: boolean; status?: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("complete_payment_order", {
    p_order_ref: n.orderRef,
    p_provider: provider,
    p_ok: n.ok,
    p_amount_cents: n.amountCents,
    p_provider_ref: n.providerRef,
    p_error: n.error,
    p_raw: toJson(n.raw),
  });
  if (error) {
    reportError(`pago ${provider}: complete_payment_order`, error, { order: n.orderRef });
    return { ok: false, retry: error.code !== "P0001" };
  }
  const r = data as { status: string; duplicate: boolean; org_id: string; amount_cents?: number; fee_cents?: number };
  if (r.status === "paid" && !r.duplicate) {
    const { data: members } = await admin.from("organization_members").select("email").eq("org_id", r.org_id).eq("status", "active");
    for (const m of members ?? []) {
      await sendEmail(
        simpleMail(m.email, "Recarga recibida", `Hemos recibido tu pago de ${formatMoney(r.amount_cents ?? 0)}. Tras el servicio de Viralizamos (${formatMoney(r.fee_cents ?? 0)}), ya tienes ${formatMoney((r.amount_cents ?? 0) - (r.fee_cents ?? 0))} más de saldo para tus campañas.`, {
          label: "Ver mi saldo",
          href: `${siteUrl()}/app/artista/dinero`,
        }),
      );
    }
  }
  return { ok: true, retry: false, status: r.status };
}
