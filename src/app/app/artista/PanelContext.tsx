"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Contexto del panel de la organización:
 *  · readOnly: el admin está en modo vista; los controles de escritura salen deshabilitados con explicación (#153).
 *  · flash: confirmación a nivel de página que sobrevive al router.refresh() (#251) y se anuncia a los
 *    lectores de pantalla (#154).
 */
type Flash = { ok: boolean; text: string } | null;
const Ctx = createContext<{ readOnly: boolean; flash: (f: Flash) => void }>({ readOnly: false, flash: () => {} });

export const READ_ONLY_HINT = "Solo lectura (modo vista)";

export function PanelProvider({ readOnly, children }: { readOnly: boolean; children: React.ReactNode }) {
  const [msg, setMsg] = useState<Flash>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = useCallback((f: Flash) => {
    setMsg(f);
    if (timer.current) clearTimeout(timer.current);
    if (f) timer.current = setTimeout(() => setMsg(null), f.ok ? 7000 : 12000);
  }, []);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <Ctx.Provider value={{ readOnly, flash }}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(1rem+var(--vz-tabbar,0px))] z-50 flex justify-center px-4">
        {msg && (
          <div className={`pointer-events-auto flex max-w-lg items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl ${msg.ok ? "border-ok/40 bg-[#10251a] text-white" : "border-danger/50 bg-[#2a1214] text-white"}`}>
            <p className="flex-1">{msg.text}</p>
            <button type="button" onClick={() => flash(null)} className="rounded-md px-2 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Cerrar aviso">×</button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export const usePanel = () => useContext(Ctx);

/** Mensaje de resultado junto a un formulario, anunciado (role=status para éxito, alert para error). */
export function ResultMsg({ msg, className = "" }: { msg: { ok: boolean; text: string } | null; className?: string }) {
  if (!msg) return null;
  return (
    <p role={msg.ok ? "status" : "alert"} className={`text-xs ${msg.ok ? "text-ok" : "text-danger"} ${className}`}>
      {msg.text}
    </p>
  );
}

/** Aviso de solo lectura para poner junto a los controles deshabilitados. */
export function ReadOnlyHint() {
  const { readOnly } = usePanel();
  return readOnly ? <p className="text-xs text-white/60">{READ_ONLY_HINT}: no se puede cambiar nada.</p> : null;
}
