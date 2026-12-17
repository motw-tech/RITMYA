"use client";
import { useEffect, useRef } from "react";
import { markCreatorNoticesRead } from "./actions";

/** Al abrir Avisos: marca como leídos los avisos hasta `until` (el más reciente enseñado) y el contador baja en el acto. */
export function MarkRead({ until }: { until: string }) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
    void markCreatorNoticesRead(until);
  }, [until]);
  return null;
}
