import { formatMoney, formatNumber } from "@/lib/pricing";

/**
 * Bonus por vídeo de una campaña del sistema anterior (sin bolsa de premios): solo si ya está dentro con el objetivo y
 * el importe que se fijaron al aceptarle. Las campañas nuevas no crean bonus (20261105190400_bolsa_ranking.sql): usan
 * la bolsa de premios (PrizeBoard).
 */
export function BonusHint({ target, cents, bonusDay }: { target: number | null; cents: number | null; bonusDay: number }) {
  if (!target || !cents) return null;
  return (
    <li className="py-2 text-foreground/80">
      <div className="flex items-center justify-between gap-3">
        <span>Bonus por rendimiento</span>
        <strong className="text-brand">+{formatMoney(cents)} por vídeo</strong>
      </div>
      <p className="mt-0.5 text-xs text-muted">
        Fijado al aceptarte: si un vídeo llega a {formatNumber(target)} views a los {bonusDay} días y sigue publicado. Si no llega, cobras lo pactado igual.
      </p>
    </li>
  );
}
