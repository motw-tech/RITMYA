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
  /** Vuelta del navegador tras pagar o cancelar (Redsys distingue las dos). */
  okUrl: string;
  koUrl: string;
  /**
   * Vuelta neutra (Adyen Hosted Checkout vuelve a la misma URL tanto si se paga como si se rechaza o cancela, #308):
   * la página lee el estado real del pedido.
   */
  returnUrl: string;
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

/**
 * Aviso de la pasarela que no es un pago y que mueve dinero ya abonado (#309): devoluciones, contracargos y
 * cancelaciones. No se aplican solos al saldo: se registran como incidencia y se avisa al equipo. «favorable» = aviso
 * a favor de Viralizamos (devolución fallida, contracargo revertido o disputa ganada): el dinero vuelve.
 */
export type PaymentEventKind = "refund" | "chargeback" | "cancellation" | "favorable";

export interface PaymentEvent {
  kind: PaymentEventKind;
  orderRef: string | null;
  providerRef: string | null;
  eventCode: string;
  success: boolean;
  amountCents: number | null;
  detail: string | null;
  raw: Record<string, unknown>;
}

export const PROVIDER_LABEL: Record<ProviderId, string> = { redsys: "Redsys (tarjeta y Bizum)", adyen: "Adyen (tarjeta)" };
