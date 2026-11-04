/**
 * Pasarela de pago para que las organizaciones recarguen saldo (#49). Decidido: Redsys o Adyen (sin elegir).
 * Interfaz común y un adaptador por pasarela; se activa con PAYMENT_PROVIDER=redsys|adyen y sus claves.
 * Sin claves, el botón de recarga no aparece y el saldo se sigue registrando a mano desde el admin.
 */
export type ProviderId = "redsys" | "adyen";

export interface CheckoutInput {
  /** Referencia del pedido (payment_orders.order_ref): 12 caracteres, los 4 primeros numéricos (requisito de Redsys). */
  orderRef: string;
  amountCents: number;
  description: string;
  /** Vuelta del navegador tras pagar o cancelar. */
  okUrl: string;
  koUrl: string;
  /** Notificación servidor a servidor (Redsys); en Adyen el webhook se configura en su panel. */
  notifyUrl: string;
}

/** Cómo se manda al pagador a la pasarela: formulario POST (Redsys) o redirección (Adyen Hosted Checkout). */
export type CheckoutStart =
  | { kind: "form"; action: string; fields: Record<string, string> }
  | { kind: "redirect"; url: string; providerRef?: string };

/** Resultado de una notificación de la pasarela ya verificada (firma correcta). */
export interface PaymentNotification {
  orderRef: string;
  ok: boolean;
  amountCents: number | null;
  providerRef: string | null;
  error: string | null;
  raw: Record<string, unknown>;
}

export const PROVIDER_LABEL: Record<ProviderId, string> = { redsys: "Redsys (tarjeta y Bizum)", adyen: "Adyen (tarjeta)" };
