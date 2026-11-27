import { redirect } from "next/navigation";

/**
 * Sin Inicio, en la app (diseño del 19/11/2026) y en la web (rediseño del 26/11/2026): se abre en Campañas. Lo
 * pendiente está en Mis campañas (punto naranja del menú) y en Avisos; los avisos de perfil, en Campañas.
 */
export default function CreatorHome() {
  redirect("/app/creador/campanas");
}
