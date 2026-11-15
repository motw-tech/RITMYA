"use client";
import { useState } from "react";
import { Icon } from "@/components/app/icons";

export function ShareLink({ link, code }: { link: string; code: string }) {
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
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row">
        <input readOnly value={link} aria-label="Tu enlace de invitación" className="input flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className="btn-primary shrink-0" onClick={copy}>
          <Icon name={copied ? "check" : "copy"} size={16} /> <span aria-live="polite">{copied ? "Copiado" : "Copiar enlace"}</span>
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-subtle">Tu código: <strong className="font-mono text-foreground">{code.toUpperCase()}</strong></span>
        <span className="text-dim" aria-hidden>·</span>
        <a className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 font-semibold text-foreground/80 hover:border-brand hover:text-foreground" href={`https://wa.me/?text=${text}`} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={14} /> WhatsApp</a>
        <a className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1 font-semibold text-foreground/80 hover:border-brand hover:text-foreground" href={`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${text}`} target="_blank" rel="noreferrer">Telegram</a>
      </div>
    </div>
  );
}
