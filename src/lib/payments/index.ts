import "server-only";
import { adyenConfig, createAdyenSession } from "@/lib/payments/adyen";
import { buildRedsysCheckout, redsysConfig } from "@/lib/payments/redsys";
import type { CheckoutInput, CheckoutStart, ProviderId } from "@/lib/payments/types";

export { PROVIDER_LABEL, type ProviderId } from "@/lib/payments/types";

/**
 * Pasarela activa: PAYMENT_PROVIDER=redsys|adyen con todas sus claves. Sin eso, null: no se ofrece recargar
 * desde el panel y los ingresos los sigue registrando el admin a mano (como hasta ahora).
 */
export function activeProvider(): ProviderId | null {
  const p = process.env.PAYMENT_PROVIDER?.trim().toLowerCase();
  if (p === "redsys") return redsysConfig() ? "redsys" : null;
  if (p === "adyen") return adyenConfig() ? "adyen" : null;
  return null;
}

export async function startCheckout(provider: ProviderId, input: CheckoutInput): Promise<CheckoutStart> {
  if (provider === "redsys") {
    const cfg = redsysConfig();
    if (!cfg) throw new Error("Redsys no está configurado.");
    return buildRedsysCheckout(cfg, input);
  }
  const cfg = adyenConfig();
  if (!cfg) throw new Error("Adyen no está configurado.");
  return createAdyenSession(cfg, input);
}

/** Importes permitidos para una recarga (en céntimos). */
export const TOPUP_MIN_CENTS = 5_000;
export const TOPUP_MAX_CENTS = 5_000_000;
