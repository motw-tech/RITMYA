"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { ConfirmButton } from "@/components/app/creator/ConfirmButton";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { PlatformInfo } from "@/lib/platforms";
import type { CreatorAccount } from "@/lib/database.types";
import { formatNumber } from "@/lib/pricing";
import type { Msg } from "@/lib/creator/result";
import { cancelLink, startLink, unlinkAccount, verifyLink } from "./actions";

/**
 * Tarjeta de una red (#114, #111, #290): sin vincular, pendiente (código en la bio), rechazada (con el motivo y
 * «Volver a intentarlo») o vinculada. Cancelar y desvincular piden confirmación y no borran la cuenta.
 */
export function LinkCard({ platform, account, autoCheck, disabled }: { platform: PlatformInfo; account: CreatorAccount | null; autoCheck: boolean; disabled?: boolean }) {
  const router = useRouter();
  const id = useId();
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const [copied, setCopied] = useState(false);
  const status = account?.link_status ?? null;
  const linked = status === "linked";
  const rejected = status === "rejected";
  const code = account?.link_code ?? null;

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, okText?: string) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      if (r.ok) {
        if (okText) setMsg({ ok: true, text: okText });
        router.refresh();
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido completar." });
    });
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

  const pill = linked
    ? <span className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-2.5 py-1 text-xs font-semibold text-ok"><Icon name="check" size={12} /> Vinculada</span>
    : rejected
      ? <span className="inline-flex items-center gap-1 rounded-full bg-danger/15 px-2.5 py-1 text-xs font-semibold text-danger"><Icon name="alert" size={12} /> Rechazada</span>
      : account
        ? <span className="inline-flex items-center gap-1 rounded-full bg-warn/15 px-2.5 py-1 text-xs font-semibold text-warn"><Icon name="clock" size={12} /> Pendiente</span>
        : null;

  return (
    <div className={`rounded-2xl border p-5 ${linked ? "border-ok/40 bg-ok/5" : rejected ? "border-danger/40 bg-surface" : "border-white/10 bg-surface"}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/5" style={{ color: platform.color }}>
          <Icon name={platform.icon} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">{platform.label}</h2>
          <p className="truncate text-xs text-subtle">{account ? `@${account.handle}` : "Sin vincular"}</p>
        </div>
        {pill}
      </div>

      {linked && account && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-subtle">
          <span>{formatNumber(account.followers)} seguidores</span>
          <span>mediana {formatNumber(account.median_views_30d)} views{account.verified ? "" : " (declaradas)"}</span>
          {account.url && <a href={account.url} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">Abrir perfil</a>}
          <span className="ml-auto">
            <ConfirmButton label="Desvincular" question="¿Desvincular? No podrás proponer ni subir vídeos con esta cuenta y tu precio sugerido se recalcula sin ella." confirmLabel="Sí, desvincular" pending={pending || !!disabled} onConfirm={() => act(() => unlinkAccount({ platform: platform.value }))} />
          </span>
        </div>
      )}

      {(!account || (status === "pending" && !code)) && (
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => startLink({ platform: platform.value, handle }));
          }}
        >
          <label htmlFor={`${id}-handle`} className="sr-only">Tu usuario de {platform.label}</label>
          <input id={`${id}-handle`} className="input" placeholder={account ? "Otra cuenta: @usuario" : platform.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} disabled={disabled} autoComplete="off" />
          <button className="btn-primary shrink-0 text-xs" disabled={pending || disabled || handle.trim().length < 1}>{pending ? "…" : "Vincular"}</button>
        </form>
      )}

      {rejected && account && (
        <div className="mt-4 space-y-2 text-xs">
          <p className="text-white/75">El equipo no pudo verificar esta cuenta{account.link_note ? `: ${account.link_note}` : "."}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-primary text-xs" disabled={pending || disabled} onClick={() => act(() => startLink({ platform: platform.value, handle: account.handle }))}>Volver a intentarlo</button>
            <ConfirmButton label="Cancelar" question="¿Cancelar la vinculación? La cuenta se queda guardada sin código." confirmLabel="Sí, cancelar" pending={pending || !!disabled} onConfirm={() => act(() => cancelLink({ platform: platform.value }))} />
          </div>
        </div>
      )}

      {status === "pending" && account && code && (
        <div className="mt-4 space-y-3 text-sm">
          <ol className="space-y-2 text-xs text-white/75">
            <li className="flex gap-2"><span className="vz-step-num shrink-0" style={{ width: 20, height: 20, fontSize: 10 }}>1</span><span>Copia este código y pégalo en tu bio de {platform.label} ({platform.bioPath}).</span></li>
            <li className="flex gap-2"><span className="vz-step-num shrink-0" style={{ width: 20, height: 20, fontSize: 10 }}>2</span><span>Guarda los cambios y pulsa <strong>Verificar</strong>{autoCheck ? "" : " (lo comprobamos a mano en menos de 24 h)"}. Cuando esté vinculada puedes quitar el código.</span></li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded-lg border border-brand/40 bg-brand/10 px-3 py-1.5 font-mono text-sm font-bold tracking-wider text-brand">{code}</code>
            <button type="button" className="btn-secondary text-xs" onClick={copy}><Icon name={copied ? "check" : "copy"} size={14} /> <span aria-live="polite">{copied ? "Copiado" : "Copiar"}</span></button>
            <button type="button" className="btn-primary text-xs" disabled={pending || disabled} onClick={() => start(async () => { setMsg(null); const r = await verifyLink({ platform: platform.value }); if (r.ok && r.data) { setMsg({ ok: r.data.linked, text: r.data.message }); router.refresh(); } else setMsg({ ok: false, text: r.error ?? "No se ha podido comprobar." }); })}>
              <Icon name="refresh" size={14} /> {pending ? "Comprobando…" : "Verificar"}
            </button>
            <span className="ml-auto">
              <ConfirmButton label="Cancelar" question="¿Cancelar la vinculación? La cuenta y sus cifras se quedan; solo se quita el código." confirmLabel="Sí, cancelar" pending={pending || !!disabled} onConfirm={() => act(() => cancelLink({ platform: platform.value }))} />
            </span>
          </div>
        </div>
      )}

      {status === "pending" && account && !code && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-subtle">
          <span>Falta verificar que esta cuenta es tuya.</span>
          <button type="button" className="btn-primary text-xs" disabled={pending || disabled} onClick={() => act(() => startLink({ platform: platform.value, handle: account.handle }))}>Obtener código para @{account.handle}</button>
        </div>
      )}

      <FormMessage msg={msg} className="mt-3 text-xs" />
    </div>
  );
}
