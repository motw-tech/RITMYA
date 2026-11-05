/**
 * Resultado de las acciones de servidor del admin (un solo tipo para todas, #190). Sin "server-only": lo usan
 * también los formularios de cliente.
 */
export interface ActionState {
  ok?: boolean;
  error?: string;
  info?: string;
  /** El servidor pide confirmar algo (importe alto, saldo negativo, pagar sin factura…) antes de seguir. */
  confirm?: string;
  /** Errores por campo (nombre del input → mensaje), para mostrarlos junto a cada campo (#267). */
  fieldErrors?: Record<string, string>;
  /** Enlace de acceso generado (equipo de una organización). */
  link?: string;
  name?: string;
  email?: string;
  /** Id del objeto creado o afectado. */
  id?: string;
  /** Doble envío detectado (mismo request_id): no se ha creado nada nuevo. */
  duplicate?: boolean;
}

export const EMPTY_STATE: ActionState = {};
