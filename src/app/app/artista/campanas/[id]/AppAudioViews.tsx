import { campaignAudioTotals } from "@/lib/sound-report";
import { formatNumber } from "@/lib/pricing";

/**
 * «Views del audio en TikTok» (especificación de RITMYA, Campaña): todas las views de los vídeos con la canción desde que
 * arrancó la campaña, no solo las de la campaña (Chartex, con caché de unas horas). Va en Suspense: no frena la página.
 */
export async function AppAudioViews({ c }: { c: { sound_url: string | null; start_date: string | null; created_at: string } }) {
  const t = await campaignAudioTotals(c);
  if (!t) return null;
  return (
    <section className="rounded-[18px] bg-cream px-5 py-4" aria-label="Views del audio en TikTok">
      <p className="text-sm text-muted">Views del audio en TikTok</p>
      <p className="text-[28px] font-extrabold leading-tight tabular-nums">{formatNumber(t.views)}</p>
      <p className="text-xs text-muted">Desde que arrancó la campaña, con todos los vídeos que usan la canción{t.creates ? ` (${formatNumber(t.creates)} vídeos nuevos)` : ""}.</p>
    </section>
  );
}
