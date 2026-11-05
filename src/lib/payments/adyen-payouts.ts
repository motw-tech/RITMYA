import "server-only";

/**
 * Pagos a creadores con Adyen (preparado para cuando se elija Adyen, #49/#56): Transfers API de la Balance
 * Platform (transferencia SEPA desde la cuenta de saldo de Viralizamos al IBAN del creador). Solo se ofrece en
 * Admin → Cobros si PAYMENT_PROVIDER=adyen y están ADYEN_TRANSFERS_API_KEY y ADYEN_BALANCE_ACCOUNT_ID.
 * La transferencia es asíncrona: aquí solo se inicia y se guarda su referencia en el cobro; el admin marca el
 * cobro como pagado cuando Adyen la confirma (o con el webhook de transferencias, cuando se configure).
 */

export interface AdyenPayoutsConfig {
  apiKey: string;
  balanceAccountId: string;
  env: "test" | "live";
}

export function adyenPayoutsConfig(env: Record<string, string | undefined> = process.env): AdyenPayoutsConfig | null {
  if (env.PAYMENT_PROVIDER?.trim().toLowerCase() !== "adyen") return null;
  const apiKey = env.ADYEN_TRANSFERS_API_KEY?.trim();
  const balanceAccountId = env.ADYEN_BALANCE_ACCOUNT_ID?.trim();
  if (!apiKey || !balanceAccountId) return null;
  return { apiKey, balanceAccountId, env: env.ADYEN_ENV === "live" ? "live" : "test" };
}

export const transfersBaseUrl = (cfg: AdyenPayoutsConfig) =>
  cfg.env === "live" ? "https://balanceplatform-api-live.adyen.com/btl/v4" : "https://balanceplatform-api-test.adyen.com/btl/v4";

export interface AdyenPayoutInput {
  amountCents: number;
  iban: string;
  holderName: string;
  /** Referencia única del intento (adyenTransferKey): también es la clave de idempotencia. */
  reference: string;
  description: string;
}

/**
 * Clave de idempotencia (y referencia) de un intento de transferencia de un cobro. Cada intento nuevo (tras un
 * rechazo de Adyen o una transferencia fallida, payouts.transfer_attempt) tiene la suya: con la misma clave Adyen
 * devolvería la respuesta guardada del intento anterior. El reintento de un reclamo atascado usa el mismo intento
 * (misma clave: no se duplica). El intento 0 usa el id del cobro, como antes de existir el contador.
 */
export function adyenTransferKey(payoutId: string, attempt: number | null | undefined): string {
  return attempt && attempt > 0 ? `${payoutId}:${attempt}` : payoutId;
}

/** Adyen ha respondido rechazando la petición: la transferencia NO existe (a diferencia de un tiempo agotado). */
export class AdyenRejectedError extends Error {
  constructor(message: string, readonly httpStatus: number) {
    super(message);
    this.name = "AdyenRejectedError";
  }
}

/** Inicia la transferencia. Devuelve el id y el estado que da Adyen (normalmente "received"). */
export async function startAdyenPayout(cfg: AdyenPayoutsConfig, input: AdyenPayoutInput, fetchImpl: typeof fetch = fetch): Promise<{ id: string; status: string }> {
  const res = await fetchImpl(`${transfersBaseUrl(cfg)}/transfers`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": cfg.apiKey, "Idempotency-Key": input.reference },
    body: JSON.stringify({
      amount: { currency: "EUR", value: input.amountCents },
      balanceAccountId: cfg.balanceAccountId,
      category: "bank",
      priority: "regular",
      reference: input.reference.slice(0, 80),
      referenceForBeneficiary: input.description.slice(0, 80),
      description: input.description.slice(0, 140),
      counterparty: {
        bankAccount: {
          accountHolder: { fullName: input.holderName.slice(0, 80) },
          accountIdentification: { type: "iban", iban: input.iban.replace(/\s+/g, "").toUpperCase() },
        },
      },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; status?: string; detail?: string; title?: string };
  // 4xx: Adyen la ha rechazado (no existe). 409 (misma clave de idempotencia en curso), 5xx o respuesta sin id: no se sabe.
  if (!res.ok && res.status < 500 && res.status !== 409) throw new AdyenRejectedError(`Adyen ${res.status}: ${body.detail ?? body.title ?? "no se pudo iniciar la transferencia"}`, res.status);
  if (!res.ok || !body.id) throw new Error(`Adyen ${res.status}: ${body.detail ?? body.title ?? "no se pudo iniciar la transferencia"}`);
  return { id: body.id, status: body.status ?? "received" };
}
