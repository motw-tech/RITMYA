"use client";
import { useEffect, useState } from "react";

/** Móvil con notificaciones de vídeo aprobado que van entrando y saliendo, con importes distintos. Decorativo. */
export function PaymentPhone({ app, messages, time, every = 4200 }: { app: string; messages: string[]; time: string; every?: number }) {
  const list = messages.length ? messages : ["Vídeo aprobado: el importe ya está en tu saldo"];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (list.length < 2) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Se detiene tras dar dos vueltas a los mensajes (movimiento automático limitado).
    let n = 0;
    const t = setInterval(() => {
      if (++n >= list.length * 2) clearInterval(t);
      setI((k) => (k + 1) % list.length);
    }, every);
    return () => clearInterval(t);
  }, [list.length, every]);
  return (
    <div className="pointer-events-none absolute -bottom-40 left-1/2 w-[min(260px,88%)] -translate-x-1/2 sm:w-[min(280px,88%)]" aria-hidden>
      <div className="relative aspect-[9/17] rounded-[2.4rem] border-[8px] border-border bg-background">
        <div className="absolute left-1/2 top-2 h-4 w-20 -translate-x-1/2 rounded-full bg-border" />
        {/* key={i} reinicia la animación de entrada/salida en cada mensaje */}
        <div key={i} className="vz-notify absolute left-2 right-2 top-10 rounded-2xl bg-brand-ink p-3 text-white shadow-[0_10px_30px_rgba(0,0,0,.25)]" style={{ animationDuration: `${every}ms` }}>
          <div className="flex items-center justify-between text-[10px] text-white/85">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-3.5 w-3.5 rounded-[4px] bg-white/90" />
              {app}
            </span>
            <span>{time}</span>
          </div>
          <p className="mt-1.5 text-center text-xs font-semibold leading-snug">{list[i]}</p>
        </div>
        <div className="absolute left-4 right-4 top-[7.2rem] space-y-2 opacity-60">
          <div className="h-3 w-2/3 rounded bg-border" />
          <div className="h-3 w-1/2 rounded bg-border" />
        </div>
      </div>
    </div>
  );
}
