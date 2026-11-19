"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { markCreatorNoticesRead } from "./actions";

/** Al abrir Avisos: marca como leídos los nuevos y refresca el menú para que el contador baje en el acto. */
export function MarkRead({ ids }: { ids: string[] }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !ids.length) return;
    done.current = true;
    void markCreatorNoticesRead(ids).then(() => router.refresh());
  }, [ids, router]);
  return null;
}
