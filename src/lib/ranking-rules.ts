/**
 * Reglas y puntos del ranking (sin dependencias de servidor: se prueban con vitest). RULES describe cada regla con
 * el mismo cálculo que aplica scoreRow (#124).
 */
export const POINTS = {
  approved_video: 10, // cada vídeo aprobado en el periodo
  on_time: 5, // campaña cuyo primer vídeo ENVIADO llegó dentro del plazo
  campaign_done: 8, // campaña terminada con vídeos aprobados en el periodo
  views_ratio_max: 15, // hasta 15 puntos por vídeo según sus views frente a tu mediana
  warning: -10,
  penalty: -25,
  streak_bonus: 5, // cada 3 vídeos aprobados en el periodo sin ningún aviso ni penalización
};

export const RULES: { text: string; points: string; negative?: boolean }[] = [
  { text: "Cada vídeo aprobado", points: `+${POINTS.approved_video}` },
  { text: "Campaña en la que tu primer vídeo enviado llegó dentro del plazo", points: `+${POINTS.on_time}` },
  { text: "Views de cada vídeo por encima de tu propia mediana (no de la de otros): 5 puntos por cada media vez que la superas", points: `hasta +${POINTS.views_ratio_max}` },
  { text: "Campaña terminada en la que tienes vídeos aprobados", points: `+${POINTS.campaign_done}` },
  { text: "Cada 3 vídeos aprobados, si no tienes avisos ni penalizaciones", points: `+${POINTS.streak_bonus}` },
  { text: "Aviso", points: String(POINTS.warning), negative: true },
  { text: "Penalización", points: String(POINTS.penalty), negative: true },
];

export interface RankRow {
  creator_id: string;
  name: string;
  avatar: string | null;
  points: number;
  videos: number;
  on_time: number;
  strikes: number;
  breakdown: Record<string, number>;
}

/** Primer día del trimestre (YYYY-MM-DD). */
export type RankComponents = { creator_id: string; name: string; avatar: string | null; videos: number; on_time: number; views_points: number; campaigns_done: number; warnings: number; penalties: number };

/** Puntos a partir de los componentes de creator_ranking. Pura: misma regla que RULES. */
export function scoreRow(r: RankComponents): RankRow {
  const breakdown: Record<string, number> = {};
  const add = (k: string, p: number) => {
    if (p) breakdown[k] = p;
  };
  const strikes = r.warnings + r.penalties;
  add("Vídeos aprobados", r.videos * POINTS.approved_video);
  add("Entregas a tiempo", r.on_time * POINTS.on_time);
  add("Views sobre tu media", r.views_points);
  add("Campañas completadas", r.campaigns_done * POINTS.campaign_done);
  add("Sin incidencias", strikes === 0 && r.videos >= 3 ? POINTS.streak_bonus * Math.floor(r.videos / 3) : 0);
  add("Avisos", r.warnings * POINTS.warning);
  add("Penalizaciones", r.penalties * POINTS.penalty);
  const points = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { creator_id: r.creator_id, name: r.name, avatar: r.avatar, points, videos: r.videos, on_time: r.on_time, strikes, breakdown };
}

