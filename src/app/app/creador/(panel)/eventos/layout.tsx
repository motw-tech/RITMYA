import { notFound } from "next/navigation";
import { EVENTS_ENABLED } from "@/lib/events";

/** Eventos cerrados mientras EVENTS_ENABLED no esté activo (lanzamiento sin eventos, reunión del 06/11/2026). */
export default function CreatorEventsLayout({ children }: { children: React.ReactNode }) {
  if (!EVENTS_ENABLED) notFound();
  return children;
}
