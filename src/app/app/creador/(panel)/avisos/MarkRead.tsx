"use client";
import { useEffect, useRef } from "react";
import { markCreatorNoticesRead } from "./actions";

/** Al abrir Avisos: marca como leídos los nuevos y refresca el menú para que el contador baje en el acto. */
export function MarkRead({ ids }: { ids: string[] }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !ids.length) return;
    done.current = true;
    // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
    void markCreatorNoticesRead(ids);
  }, [ids]);
  return null;
}
