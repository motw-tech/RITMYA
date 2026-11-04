"use server";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { activeProvider, startCheckout, TOPUP_MAX_CENTS, TOPUP_MIN_CENTS } from "@/lib/payments";
import { newOrderRef } from "@/lib/payments/redsys";
import type { CheckoutStart } from "@/lib/payments/types";

/**
 * Recarga de saldo con la pasarela (#49): crea el pedido y devuelve cómo ir a pagar. El ingreso no se registra
 * aquí: lo registra la notificación firmada de la pasarela (/api/pagos/*), una sola vez por pedido.
 */
export async function startTopUp(input: { amount_eur: number }): Promise<{ ok: boolean; error?: string; checkout?: CheckoutStart }> {
  const s = await requireRole("artist");
  const p = z.object({ amount_eur: z.number().min(TOPUP_MIN_CENTS / 100).max(TOPUP_MAX_CENTS / 100) }).safeParse(input);
  if (!p.success) return { ok: false, error: `Indica un importe entre ${TOPUP_MIN_CENTS / 100} € y ${(TOPUP_MAX_CENTS / 100).toLocaleString("es-ES")} €.` };
  const provider = activeProvider();
  if (!provider) return { ok: false, error: "El pago con tarjeta no está disponible. Escríbenos y te pasamos los datos para la transferencia." };
  const bundle = await getMyOrg(s.userId);
  if (!bundle) return { ok: false, error: "Tu cuenta no pertenece a ninguna organización." };
  const admin = createAdminClient();
  // Freno a los dobles clics y a los reintentos en bucle: como mucho 5 pedidos sin pagar en 10 minutos.
  const { count } = await admin.from("payment_orders").select("id", { count: "exact", head: true }).eq("org_id", bundle.org.id).eq("status", "created").gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  if ((count ?? 0) >= 5) return { ok: false, error: "Has iniciado varios pagos seguidos. Espera unos minutos o termina el que tienes abierto." };

  const amountCents = Math.round(p.data.amount_eur * 100);
  const orderRef = newOrderRef();
  const { data: order, error } = await admin.from("payment_orders").insert({ org_id: bundle.org.id, provider, order_ref: orderRef, amount_cents: amountCents, created_by: s.userId }).select("id").single();
  if (error || !order) return { ok: false, error: dbErrorMessage(error) };
  const back = `${siteUrl()}/app/artista/dinero`;
  try {
    const checkout = await startCheckout(provider, {
      orderRef,
      amountCents,
      description: `Recarga de saldo · ${bundle.org.name}`,
      okUrl: `${back}?pago=ok&pedido=${orderRef}`,
      koUrl: `${back}?pago=ko&pedido=${orderRef}`,
      returnUrl: `${back}?pedido=${orderRef}`,
      notifyUrl: `${siteUrl()}/api/pagos/redsys`,
    });
    if (checkout.kind === "redirect" && checkout.providerRef) await admin.from("payment_orders").update({ provider_ref: checkout.providerRef }).eq("id", order.id);
    await logActivity(s.userId, "payment.started", "organization", bundle.org.id, { order: orderRef, provider, amount_cents: amountCents });
    return { ok: true, checkout };
  } catch (e) {
    reportError("startTopUp", e, { orderRef });
    await admin.from("payment_orders").update({ status: "cancelled", error: e instanceof Error ? e.message.slice(0, 300) : "error" }).eq("id", order.id);
    return { ok: false, error: "No hemos podido abrir la pasarela de pago. Inténtalo de nuevo en unos minutos." };
  }
}
