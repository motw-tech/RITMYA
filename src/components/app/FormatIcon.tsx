import { Icon } from "@/components/app/icons";
import { FORMAT_INFO, isFormat } from "@/lib/campaign-formats";

/**
 * Icono de un formato de campaña, el mismo en el creador y en el artista (especificación del 20/11/2026): Baile = figura
 * bailando, Lip sync = micrófono, Fotos = cámara. Con `label`, el nombre al lado. Un formato desconocido no pinta nada.
 */
export function FormatIcon({ format, size = 16, label = false, className = "" }: { format: string | null | undefined; size?: number; label?: boolean; className?: string }) {
  if (!isFormat(format)) return null;
  const info = FORMAT_INFO[format];
  if (!label) return <Icon name={info.icon} size={size} className={className} aria-label={info.label} role="img" aria-hidden={undefined} />;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`}>
      <Icon name={info.icon} size={size} />
      {info.label}
    </span>
  );
}
