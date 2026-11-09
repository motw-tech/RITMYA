/**
 * Icono de la marca (favicon, icono de iOS): una «r» blanca con dos ecos (la misma «r» desplazada), el mismo eco que la última letra
 * del logo de texto (src/components/Logo.tsx), sobre un cuadrado redondeado con el color de marca.
 * src/app/icon.svg es esta misma figura con el color por defecto y src/app/favicon.ico (16/32/48 px, para navegadores
 * sin SVG) sale de scripts/brand-icons.py, que repite la geometría: si cambias el dibujo, regenera los dos.
 * El icono de iOS (src/app/apple-touch-icon.png) la usa con el color de marca del tema.
 * Sin texto ni fuentes: se ve igual en cualquier navegador y tamaño.
 */
export function brandIconSvg(brand = "#ff5a36", opts: { rounded?: boolean } = {}): string {
  const rx = opts.rounded === false ? 0 : 14;
  // La «r»: asta y hombro (cuarto de círculo con un tramo recto). Los ecos son la misma «r» desplazada a la derecha.
  const r = "M15 47 V30 A10 10 0 0 1 25 20 H28";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${brand}"/>
      <stop offset="1" stop-color="${brand}" stop-opacity="0.82"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="${rx}" fill="#14213d"/>
  <rect width="64" height="64" rx="${rx}" fill="url(#g)"/>
  <g transform="translate(0 -1.5)" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round">
    <path d="${r}" transform="translate(20 0)" stroke-opacity="0.28"/>
    <path d="${r}" transform="translate(10 0)" stroke-opacity="0.55"/>
    <path d="${r}"/>
  </g>
</svg>`;
}
