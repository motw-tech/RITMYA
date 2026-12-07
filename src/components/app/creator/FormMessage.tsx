import type { Msg } from "@/lib/creator/result";

/**
 * Mensaje de resultado de un formulario del panel (#118, #127): siempre visible tras la acción y anunciado por los
 * lectores de pantalla (role="alert" para errores, role="status" para éxitos).
 */
export function FormMessage({ msg, className = "text-sm", tone = "panel" }: { msg: Msg; className?: string; tone?: "panel" | "auth" }) {
  if (!msg) return <span aria-live="polite" className="sr-only" />;
  const color = msg.ok ? "text-ok" : tone === "auth" ? "text-[#ff8a73]" : "text-danger";
  return (
    <p role={msg.ok ? "status" : "alert"} aria-live={msg.ok ? "polite" : "assertive"} className={`whitespace-pre-line ${className} ${color}`}>
      {msg.text}
    </p>
  );
}
