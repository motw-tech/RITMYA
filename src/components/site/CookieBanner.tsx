"use client";
import { useEffect, useState } from "react";
import Link from "next/link";

const KEY = "vz_cookies";

/** Banner de cookies con rechazo en un clic. De momento solo hay cookies técnicas; se guarda la elección. */
export function CookieBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    // Se evalúa tras montar para no romper la hidratación; el timeout evita el setState síncrono en el efecto.
    const t = setTimeout(() => {
      try {
        if (!localStorage.getItem(KEY)) setShow(true);
      } catch {
        /* sin storage */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const choose = (v: "all" | "essential") => {
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* sin storage */
    }
    setShow(false);
  };
  if (!show) return null;
  return (
    <div role="dialog" aria-label="Cookies" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-xl border border-border bg-surface p-4 shadow-lg">
      <p className="text-sm text-foreground">
        Usamos cookies técnicas imprescindibles y, solo si lo aceptas, analítica anónima.{" "}
        <Link href="/legal#cookies" className="underline">
          Más información
        </Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button className="btn-secondary flex-1" onClick={() => choose("essential")}>
          Solo esenciales
        </button>
        <button className="btn-primary flex-1" onClick={() => choose("all")}>
          Aceptar todas
        </button>
      </div>
    </div>
  );
}
