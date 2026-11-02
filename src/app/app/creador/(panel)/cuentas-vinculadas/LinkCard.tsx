"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import type { PlatformInfo } from "@/lib/platforms";
import type { CreatorAccount } from "@/lib/database.types";
import { formatNumber } from "@/lib/pricing";
import { startLink, unlinkAccount, verifyLink } from "../actions";



type Msg = { ok: boolean; text: string } | null;

export function LinkCard({ platform, account }: { platform: PlatformInfo; account: CreatorAccount | null }) {
  const router = useRouter();
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const linked = account?.link_status === "linked";
  const code = account?.link_code ?? null;

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* copiar a mano */
    }
  };

  return (
    <div className={`rounded-2xl border p-5 ${linked ? "border-ok/40 bg-ok/5" : "border-white/10 bg-surface"}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/5" style={{ color: platform.color }}>
          <Icon name={platform.icon} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{platform.label}</p>
          <p className="truncate text-xs text-white/50">{account ? `@${account.handle}` : platform.enabled ? "Sin vincular" : "Próximamente"}</p>
        </div>
        {linked ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-2.5 py-1 text-xs font-semibold text-ok"><Icon name="check" size={12} /> Vinculada</span>
        ) : account ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2.5 py-1 text-xs font-semibold text-warn"><Icon name="clock" size={12} /> Pendiente</span>
        ) : !platform.enabled ? (
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-white/60">Pronto</span>
        ) : null}
      </div>

      {linked && account && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/60">
          <span>{formatNumber(account.followers)} seguidores</span>
          <span>mediana {formatNumber(account.median_views_30d)} views</span>
          {account.url && <a href={account.url} target="_blank" rel="noreferrer" className="text-brand hover:underline">Abrir perfil</a>}
          <button className="ml-auto text-white/40 hover:text-danger" disabled={pending} onClick={() => start(async () => { const r = await unlinkAccount({ platform: platform.value }); if (r.ok) router.refresh(); else setMsg({ ok: false, text: r.error ?? "Error" }); })}>Desvincular</button>
        </div>
      )}

      {!linked && platform.enabled && !account && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await startLink({ platform: platform.value, handle });
              setMsg(r.ok ? null : { ok: false, text: r.error ?? "Error" });
              if (r.ok) router.refresh();
            });
          }}
        >
          <input className="input" placeholder={platform.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} />
          <button className="btn-primary shrink-0 text-xs" disabled={pending || handle.trim().length < 2}>{pending ? "…" : "Vincular"}</button>
        </form>
      )}

      {!linked && account && code && (
        <div className="mt-4 space-y-3 text-sm">
          <ol className="space-y-2 text-xs text-white/70">
            <li className="flex gap-2"><span className="vz-step-num shrink-0" style={{ width: 20, height: 20, fontSize: 10 }}>1</span><span>Copia este código y pégalo en tu bio de {platform.label} ({platform.bioPath}).</span></li>
            <li className="flex gap-2"><span className="vz-step-num shrink-0" style={{ width: 20, height: 20, fontSize: 10 }}>2</span><span>Guarda los cambios en la app y pulsa <strong>Verificar</strong>. Cuando esté vinculada puedes quitar el código.</span></li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-brand/40 bg-brand/10 px-3 py-1.5 font-mono text-sm font-bold tracking-wider text-brand">{code}</code>
            <button type="button" className="btn-secondary text-xs" onClick={copy}><Icon name={copied ? "check" : "copy"} size={14} /> {copied ? "Copiado" : "Copiar"}</button>
            <button type="button" className="btn-primary text-xs" disabled={pending} onClick={() => start(async () => { const r = await verifyLink({ platform: platform.value }); if (r.ok && r.data) { setMsg({ ok: r.data.linked, text: r.data.message }); router.refresh(); } else setMsg({ ok: false, text: r.error ?? "Error" }); })}>
              <Icon name="refresh" size={14} /> {pending ? "Comprobando…" : "Verificar"}
            </button>
            <button type="button" className="ml-auto text-xs text-white/40 hover:text-danger" disabled={pending} onClick={() => start(async () => { const r = await unlinkAccount({ platform: platform.value }); if (r.ok) router.refresh(); })}>Cancelar</button>
          </div>
        </div>
      )}

      {!linked && account && !code && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-white/60">
          <span>Falta verificar que esta cuenta es tuya.</span>
          <button type="button" className="btn-primary text-xs" disabled={pending} onClick={() => start(async () => { const r = await startLink({ platform: platform.value, handle: account.handle }); if (r.ok) router.refresh(); else setMsg({ ok: false, text: r.error ?? "Error" }); })}>
            Obtener código
          </button>
        </div>
      )}

      {msg && <p className={`mt-3 text-xs ${msg.ok ? "text-ok" : "text-warn"}`}>{msg.text}</p>}
    </div>
  );
}
