/**
 * En qué está el dinero de un vídeo aprobado (SQL creator_video_money, 29/12/2026). Antes la app decía «Aprobado · en tu
 * cartera» también con el dinero retenido, y el creador no entendía por qué no le salía en el saldo.
 */
export type VideoMoneyState = "wallet" | "paid" | "in_payout" | "pending" | "held_missing" | "held_account" | "awaiting_payment" | "cancelled" | "none";

export interface VideoMoneyView {
  label: string;
  tone: "ok" | "review" | "danger";
  /** Qué pasa y qué hacer, para el creador. */
  why?: string;
}

const VIEW: Record<Exclude<VideoMoneyState, "none">, VideoMoneyView> = {
  wallet: { label: "Aprobado · en tu cartera", tone: "ok" },
  paid: { label: "Aprobado · cobrado", tone: "ok" },
  in_payout: { label: "Aprobado · en tu cobro", tone: "ok" },
  pending: { label: "Aprobado · pendiente de abonar", tone: "review" },
  held_missing: { label: "Retenido", tone: "danger", why: "No encontramos tu publicación en TikTok: puede que la hayas borrado, archivado o puesto en privado. Vuelve a ponerla pública y, cuando la comprobemos, se libera. Si está publicada, escríbenos desde Ayuda." },
  held_account: { label: "Retenido", tone: "danger", why: "La publicación aparece en una cuenta que no es la que tienes vinculada. Ritmya lo está revisando: escríbenos desde Ayuda si es tuya." },
  awaiting_payment: { label: "Aprobado · pendiente de pago", tone: "review", why: "El artista aún no tiene saldo para pagar este vídeo. En cuanto lo añada, te lo abonamos." },
  cancelled: { label: "Pago anulado", tone: "danger", why: "El pago de este vídeo se anuló. Si tienes dudas, escríbenos desde Ayuda." },
};

/** null: sin pago todavía (se dice el estado del vídeo, como siempre) o un estado que no conocemos. */
export const videoMoneyView = (state: string | null | undefined): VideoMoneyView | null => VIEW[state as keyof typeof VIEW] ?? null;

export const isHeld = (state: string | null | undefined) => state === "held_missing" || state === "held_account";

/** Para la ficha del creador en el admin. */
export const heldReasonAdmin = (state: string | null | undefined): string | null =>
  state === "held_missing" ? "Retenido: no encontramos la publicación (borrada, archivada o privada)" : state === "held_account" ? "Retenido: publicado desde otra cuenta" : null;
