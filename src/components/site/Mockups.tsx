/**
 * Maquetas de pantalla puramente ilustrativas (sin datos reales), al estilo de las
 * "app cards" de las landings de producto. Todas llevan la etiqueta "Ejemplo".
 */

function Tag() {
  return <span className="absolute right-3 top-3 rounded-full bg-background px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted">Ejemplo</span>;
}

/** Tarjeta vertical tipo vídeo corto, con el sound y las views. */
export function VideoCard({ handle, sound, views, tilt = 0 }: { handle: string; sound: string; views: string; tilt?: number }) {
  return (
    <div
      className="relative aspect-[9/16] w-40 shrink-0 overflow-hidden rounded-2xl border border-border bg-foreground text-white shadow-sm sm:w-44"
      style={{ transform: `rotate(${tilt}deg)` }}
      aria-hidden
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,90,54,.55),transparent_55%),radial-gradient(circle_at_80%_90%,rgba(199,244,100,.35),transparent_50%)]" />
      <div className="absolute inset-x-0 bottom-0 p-3">
        <p className="text-xs font-semibold">{handle}</p>
        <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-white/85">
          <span aria-hidden>♪</span> {sound}
        </p>
        <p className="mt-2 text-[11px] text-white/70">{views} views</p>
      </div>
      <span className="absolute right-2 top-2 rounded-full bg-white/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-white/80">Ejemplo</span>
    </div>
  );
}

/** Maqueta de brief de campaña. */
export function BriefMock() {
  return (
    <div className="card relative mt-5 text-left text-sm">
      <Tag />
      <p className="eyebrow">Campaña</p>
      <p className="mt-1 font-semibold">“Noche en vela” · single</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
        <div><dt className="text-muted">Presupuesto</dt><dd className="font-semibold">1.500 €</dd></div>
        <div><dt className="text-muted">Creadores</dt><dd className="font-semibold">12</dd></div>
        <div><dt className="text-muted">Plataformas</dt><dd className="font-semibold">TikTok · Reels</dd></div>
        <div><dt className="text-muted">Fecha límite</dt><dd className="font-semibold">10 días</dd></div>
      </dl>
    </div>
  );
}

/** Maqueta de aprobación de borrador. */
export function ApprovalMock() {
  return (
    <div className="card relative mt-5 text-left text-sm">
      <Tag />
      <p className="eyebrow">Borrador recibido</p>
      <p className="mt-1 font-semibold">@creadora · 18.000 views de media</p>
      <p className="mt-1 text-xs text-muted">Precio: 90 € · entrega en 3 días</p>
      <div className="mt-3 flex gap-2">
        <span className="btn-primary pointer-events-none px-3 py-1.5 text-xs">Aprobar</span>
        <span className="btn-secondary pointer-events-none px-3 py-1.5 text-xs">Pedir cambios</span>
      </div>
    </div>
  );
}

/** Maqueta de notificación de pago. */
export function PaymentMock() {
  return (
    <div className="card relative mt-5 text-left text-sm">
      <Tag />
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ok/15 text-ok" aria-hidden>✓</span>
        <div>
          <p className="font-semibold">Pago de 90 € en camino</p>
          <p className="text-xs text-muted">Vídeo verificado · cobras en 48 h</p>
        </div>
      </div>
      <p className="mt-3 text-xs text-muted">Bonus posible el día 30: +27 € si superas 36.000 views.</p>
    </div>
  );
}
