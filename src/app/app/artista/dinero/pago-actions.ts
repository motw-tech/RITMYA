"use server";
import { z } from "zod";
import { orgGuard } from "@/lib/orgs";
import { createAdminClient } from "@/lib/supabase/admin";
import { siteUrl } from "@/lib/env";
import { dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { activeProvider, startCheckout, TOPUP_MAX_CENTS, TOPUP_MIN_CENTS } from "@/lib/payments";
import { newOrderRef } from "@/lib/payments/redsys";
import type { CheckoutStart } from "@/lib/payments/types";

/** Un pedido sin completar en 24 h se da por abandonado (#355). Si el banco lo confirma después, se registra igual. */
const TOPUP_EXPIRY_MS = 24 * 3_600_000;

/**
 * Recarga de saldo con la pasarela (#49): crea el pedido y devuelve cómo ir a pagar. El ingreso no se registra
 * aquí: lo registra la notificación firmada de la pasarela (/api/pagos/*), una sola vez por pedido.
 * La organización es la que se ve en la página (org_id del formulario, no la cookie) y pasa por orgGuard (#355):
 * miembro activo. Recargar mete dinero y no lo mueve: basta con el permiso de campañas, como en «Saldo y facturas»,
 * que ven todos los miembros, y se permite aunque la organización esté pausada (normalmente, para salir de la pausa
 * por falta de saldo). El abono lo hace complete_payment_order, que no mira el estado de la organización.
 */
export async function startTopUp(input: { org_id: string; amount_eur: number }): Promise<{ ok: boolean; error?: string; checkout?: CheckoutStart }> {
  const p = z.object({ org_id: z.string().uuid(), amount_eur: z.number().min(TOPUP_MIN_CENTS / 100).max(TOPUP_MAX_CENTS / 100) }).safeParse(input);
  if (!p.success) return { ok: false, error: `Indica un importe entre ${formatMoney(TOPUP_MIN_CENTS)} y ${formatMoney(TOPUP_MAX_CENTS)}.` };
  const g = await orgGuard({ orgId: p.data.org_id }, "campaigns", { allowPaused: true });
  if (!g.ok) return { ok: false, error: g.error };
  const s = g.s;
  const provider = activeProvider();
  if (!provider) return { ok: false, error: "El pago con tarjeta no está disponible. Escríbenos y te pasamos los datos para la transferencia." };
  const admin = createAdminClient();
  const { data: org } = await admin.from("organizations").select("id, name").eq("id", g.orgId).maybeSingle();
  if (!org) return { ok: false, error: "No encontrado." };
  // Pedidos abandonados: se marcan como caducados para que no se queden «Sin completar» para siempre (#355).
  const { error: expErr } = await admin
    .from("payment_orders")
    .update({ status: "cancelled", error: "Caducado sin pago" })
    .eq("org_id", g.orgId)
    .eq("status", "created")
    .lt("created_at", new Date(Date.now() - TOPUP_EXPIRY_MS).toISOString());
  if (expErr) reportError("startTopUp: caducar pedidos", expErr, { org: g.orgId });
  // Freno a los dobles clics y a los reintentos en bucle: como mucho 5 pedidos sin pagar en 10 minutos.
  const { count } = await admin.from("payment_orders").select("id", { count: "exact", head: true }).eq("org_id", org.id).eq("status", "created").gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
  if ((count ?? 0) >= 5) return { ok: false, error: "Has iniciado varios pagos seguidos. Espera unos minutos o termina el que tienes abierto." };

  const amountCents = Math.round(p.data.amount_eur * 100);
  const orderRef = newOrderRef();
  const { data: order, error } = await admin.from("payment_orders").insert({ org_id: org.id, provider, order_ref: orderRef, amount_cents: amountCents, created_by: s.userId }).select("id").single();
  if (error || !order) return { ok: false, error: dbErrorMessage(error) };
  const back = `${siteUrl()}/app/artista/dinero`;
  try {
    const checkout = await startCheckout(provider, {
      orderRef,
      amountCents,
      description: `Recarga de saldo · ${org.name}`,
      okUrl: `${back}?org=${org.id}&pago=ok&pedido=${orderRef}`,
      koUrl: `${back}?org=${org.id}&pago=ko&pedido=${orderRef}`,
      returnUrl: `${back}?org=${org.id}&pedido=${orderRef}`,
      notifyUrl: `${siteUrl()}/api/pagos/redsys`,
    });
    if (checkout.kind === "redirect" && checkout.providerRef) await admin.from("payment_orders").update({ provider_ref: checkout.providerRef }).eq("id", order.id);
    await logActivity(s.userId, "payment.started", "organization", org.id, { order: orderRef, provider, amount_cents: amountCents });
    return { ok: true, checkout };
  } catch (e) {
    reportError("startTopUp", e, { orderRef });
    await admin.from("payment_orders").update({ status: "cancelled", error: e instanceof Error ? e.message.slice(0, 300) : "error" }).eq("id", order.id);
    return { ok: false, error: "No hemos podido abrir la pasarela de pago. Inténtalo de nuevo en unos minutos." };
  }
}
