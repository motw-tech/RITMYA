"use client";
import { useState } from "react";
import { Icon } from "@/components/app/icons";

/** Enlace de invitación en la app (diseño del 19/11/2026): el enlace con el código, «Copiar enlace» y WhatsApp. */
export function AppShare({ link, code }: { link: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* el usuario puede copiarlo a mano */
    }
  };
  const text = encodeURIComponent(`Cobra por hacer vídeos con canciones en TikTok, Instagram o YouTube. Regístrate con mi enlace: ${link}`);
  const shown = link.replace(/^https?:\/\/(www\.)?/, "").replace(/\?.*$/, "");
  return (
    <div className="space-y-3">
      <div className="vz-app-row vz-app-card">
        <Icon name="link" size={18} className="shrink-0" />
        <span className="min-w-0 flex-1 truncate text-[15px]">{shown} · <span className="font-mono">{code.toUpperCase()}</span></span>
      </div>
      <button type="button" className="vz-app-btn w-full" onClick={copy}>
        <span aria-live="polite">{copied ? "Enlace copiado" : "Copiar enlace"}</span>
      </button>
      <a className="vz-app-btn-ghost w-full" href={`https://wa.me/?text=${text}`} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
    </div>
  );
}
