"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Aviso cuando, en modo vista, se intenta guardar algo: la acción se ha bloqueado y no se ha cambiado nada. */
export function ReadOnlyNotice() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  if (params.get("solo-lectura") !== "1") return null;
  const close = () => {
    const q = new URLSearchParams(params.toString());
    q.delete("solo-lectura");
    router.replace(q.size ? `${pathname}?${q.toString()}` : pathname, { scroll: false });
  };
  return (
    <div role="alert" className="fixed inset-x-0 bottom-[calc(1rem+var(--vz-tabbar,0px))] z-50 mx-auto flex w-[calc(100%-2rem)] max-w-md items-start gap-3 rounded-xl border border-white/15 bg-[#141416] px-4 py-3 text-sm text-white shadow-2xl">
      <p className="flex-1">
        <strong>Modo vista: solo lectura.</strong> No se ha guardado nada. Sal del modo vista para hacer cambios.
      </p>
      <button type="button" onClick={close} className="rounded-md px-2 text-white/70 hover:bg-white/10 hover:text-white" aria-label="Cerrar aviso">
        ×
      </button>
    </div>
  );
}
