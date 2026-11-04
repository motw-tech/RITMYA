"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const KEY = "vz_cookies";
/** Versión del aviso: si cambia (p. ej. al añadir analítica con consentimiento), se vuelve a mostrar. */
const VERSION = "2026-11-04";
const OPEN_EVENT = "vz:cookies";

interface Stored {
  v: string;
  at: string;
}

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Stored;
    return s && s.v === VERSION ? s : null;
  } catch {
    return null;
  }
}

/**
 * Aviso de cookies. Hoy solo hay cookies técnicas (sesión de Supabase y, para admins, el modo "ver como"),
 * que no necesitan consentimiento: el aviso informa y se cierra con "Entendido". No hay analítica ni publicidad.
 * Se guarda en este navegador que se ha visto (con fecha y versión) y se puede volver a abrir desde el footer.
 * Si algún día se añade analítica, aquí habrá que pedir consentimiento por categorías antes de cargarla.
 */
export function CookieBanner() {
  const [show, setShow] = useState(false);
  const [seenAt, setSeenAt] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Se evalúa tras montar para no romper la hidratación; el timeout evita el setState síncrono en el efecto.
    const t = setTimeout(() => {
      const s = read();
      setSeenAt(s?.at ?? null);
      if (!s) setShow(true);
    }, 0);
    const reopen = () => {
      returnTo.current = document.activeElement as HTMLElement | null;
      setSeenAt(read()?.at ?? null);
      setShow(true);
      setTimeout(() => button.current?.focus(), 0);
    };
    window.addEventListener(OPEN_EVENT, reopen);
    return () => {
      clearTimeout(t);
      window.removeEventListener(OPEN_EVENT, reopen);
    };
  }, []);

  const close = () => {
    const at = new Date().toISOString();
    try {
      localStorage.setItem(KEY, JSON.stringify({ v: VERSION, at } satisfies Stored));
    } catch {
      /* sin storage: se volverá a mostrar en la próxima visita */
    }
    setSeenAt(at);
    setShow(false);
    // Devolvemos el foco a donde estaba (p. ej. el enlace del footer que reabrió el aviso).
    returnTo.current?.focus?.();
    returnTo.current = null;
  };

  if (!show) return null;
  return (
    <section aria-label="Aviso de cookies" aria-describedby="vz-cookies-texto" className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-xl rounded-xl border border-border bg-surface p-4 shadow-lg">
      <p id="vz-cookies-texto" className="text-sm text-foreground">
        Solo usamos cookies técnicas, imprescindibles para iniciar sesión y que la web funcione. No usamos analítica ni publicidad.{" "}
        <Link href="/legal#cookies" className="underline">
          Política de cookies
        </Link>
        {seenAt && <span className="mt-1 block text-xs text-muted">Aviso visto el {new Date(seenAt).toLocaleDateString("es-ES")}.</span>}
      </p>
      <div className="mt-3 flex gap-2">
        <button ref={button} type="button" className="flex-1 rounded-full bg-brand-ink px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-foreground" onClick={close}>
          Entendido
        </button>
      </div>
    </section>
  );
}

/** Enlace permanente (footer) para volver a ver el aviso de cookies. */
export function CookiePrefsButton({ className = "" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      Aviso de cookies
    </button>
  );
}
