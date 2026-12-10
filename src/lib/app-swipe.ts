/**
 * Gesto de deslizar entre apartados de la app (audio de Joan, 10/12/2026: «no se puede desplazar entre botones», «no se
 * siente clean»). Lógica pura, sin DOM, para poder probarla: SegmentedTabs la usa al mover y al soltar el dedo.
 */

/** Píxeles que hay que mover el dedo antes de decidir si el gesto es horizontal (cambiar de apartado) o vertical (scroll). */
export const SWIPE_SLOP = 10;

/**
 * ¿Hacia dónde va el gesto? Null mientras el dedo apenas se ha movido. Horizontal solo si lo es claramente: un scroll
 * algo torcido sigue siendo scroll.
 */
export function swipeAxis(dx: number, dy: number): "x" | "y" | null {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ax < SWIPE_SLOP && ay < SWIPE_SLOP) return null;
  return ax > ay * 1.2 ? "x" : "y";
}

/**
 * Cuánto se desplaza el contenido mientras se arrastra: sigue al dedo y, si no hay apartado hacia ese lado (el primero
 * hacia la derecha o el último hacia la izquierda), se resiste como en iOS.
 */
export function swipeOffset(dx: number, index: number, count: number): number {
  const edge = (dx > 0 && index === 0) || (dx < 0 && index === count - 1);
  return edge ? dx / 3 : dx;
}

/**
 * Al soltar: -1 (apartado anterior), 1 (siguiente) o 0 (se queda). Cambia si se arrastró más de un cuarto del ancho o
 * si fue un gesto rápido (más de 0,35 px/ms y al menos 30 px), como en las apps nativas.
 */
export function swipeResult({ dx, dt, width, index, count }: { dx: number; dt: number; width: number; index: number; count: number }): -1 | 0 | 1 {
  const dir = dx < 0 ? 1 : -1;
  const target = index + dir;
  if (dx === 0 || target < 0 || target >= count) return 0;
  const far = Math.abs(dx) > Math.max(width, 1) / 4;
  const fast = Math.abs(dx) >= 30 && Math.abs(dx) / Math.max(dt, 1) > 0.35;
  return far || fast ? dir : 0;
}
