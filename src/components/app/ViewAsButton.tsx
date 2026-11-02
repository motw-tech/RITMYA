import { startViewAs } from "@/lib/view-as";

/** Botón del admin para abrir el panel de un usuario en modo vista (solo lectura). */
export function ViewAsButton({ userId, label = "Ver su panel", className = "btn-ghost px-2 text-xs" }: { userId: string; label?: string; className?: string }) {
  return (
    <form action={startViewAs} className="inline">
      <input type="hidden" name="user_id" value={userId} />
      <button className={className} title="Abre el panel tal y como lo ve esta persona. Solo lectura.">👁 {label}</button>
    </form>
  );
}
