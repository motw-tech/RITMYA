import { startViewAs } from "@/lib/view-as";
import { requireSession, VIEW_AS_PERMISSION } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";

/**
 * Botón del admin para abrir el panel de un usuario en modo vista (solo lectura). Solo se muestra a quien tiene el
 * permiso de «ver como» (startViewAs lo vuelve a comprobar en el servidor).
 */
export async function ViewAsButton({ userId, label = "Ver su panel", className = "btn-ghost px-2 text-xs" }: { userId: string; label?: string; className?: string }) {
  const s = await requireSession();
  if (!hasPermission(s.profile, VIEW_AS_PERMISSION)) return null;
  return (
    <form action={startViewAs} className="inline">
      <input type="hidden" name="user_id" value={userId} />
      <button className={className} title="Abre el panel tal y como lo ve esta persona. Solo lectura.">👁 {label}</button>
    </form>
  );
}
