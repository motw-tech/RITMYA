"use client";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { FormMessage } from "@/components/app/creator/FormMessage";
import type { PlatformInfo } from "@/lib/platforms";
import type { CreatorAccount } from "@/lib/database.types";
import { formatNumber } from "@/lib/pricing";
import { formatDateEs } from "@/lib/dates";
import type { Msg } from "@/lib/creator/result";
import { connectAccount } from "./actions";

/**
 * Tarjeta de la cuenta de una red (reunión del 09/11/2026): sin código en la bio. El creador escribe su usuario, Apify
 * lee el perfil y la cuenta queda conectada con sus cifras. «Actualizar cifras» vuelve a leerlo; «Cambiar usuario»
 * conecta otro (no mientras la cuenta esté en uso en una campaña: lo comprueba el servidor).
 */
export function LinkCard({ platform, account, disabled }: { platform: PlatformInfo; account: CreatorAccount | null; disabled?: boolean }) {
  const router = useRouter();
  const id = useId();
  const connected = !!account && account.link_status !== "unlinked";
  const [editing, setEditing] = useState(!connected);
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  const run = (h: string) =>
    start(async () => {
      setMsg(null);
      const r = await connectAccount({ platform: platform.value, handle: h });
      if (r.ok && r.data) {
        setMsg({ ok: true, text: r.data.message });
        setEditing(false);
        setHandle("");
        router.refresh();
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido leer el perfil." });
    });

  return (
    <div className={`rounded-xl border p-5 ${connected ? "border-ok/40 bg-ok/5" : "border-border bg-surface"}`}>
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-foreground/[0.07] text-foreground" style={{ color: platform.color.toLowerCase() === "#ffffff" ? undefined : platform.color }}>
          <Icon name={platform.icon} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{platform.label}</p>
          <p className="truncate text-xs text-subtle">{connected ? `@${account.handle}` : "Sin conectar"}</p>
        </div>
        {connected && <span className="inline-flex items-center gap-1 rounded-full bg-ok/15 px-2.5 py-1 text-xs font-semibold text-ok"><Icon name="check" size={12} /> Conectada</span>}
      </div>

      {connected && (
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
          <div><dt className="text-xs text-subtle">Seguidores</dt><dd className="font-semibold">{formatNumber(account.followers)}</dd></div>
          <div><dt className="text-xs text-subtle">Views medias (30 días)</dt><dd className="font-semibold">{formatNumber(account.median_views_30d)}</dd></div>
          {account.measured_at && <div className="col-span-2 text-xs text-subtle">Cifras del {formatDateEs(account.measured_at)}</div>}
        </dl>
      )}

      {editing ? (
        <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); if (handle.trim()) run(handle); }}>
          <label htmlFor={`${id}-handle`} className="text-xs text-subtle">Tu usuario de {platform.label}</label>
          <div className="flex flex-wrap gap-2">
            <input id={`${id}-handle`} className="input min-w-0 flex-1" placeholder={platform.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="off" disabled={disabled || pending} />
            <button type="submit" className="btn-primary text-sm" disabled={disabled || pending || !handle.trim()}>{pending ? "Leyendo perfil…" : "Conectar"}</button>
          </div>
          {pending && <p className="text-xs text-subtle">Puede tardar hasta un minuto.</p>}
          {connected && !pending && <button type="button" className="text-xs text-subtle underline" onClick={() => setEditing(false)}>Cancelar</button>}
        </form>
      ) : (
        connected && (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary text-xs" disabled={disabled || pending} onClick={() => run(account.handle)}>
              <Icon name="refresh" size={14} /> {pending ? "Leyendo perfil…" : "Actualizar cifras"}
            </button>
            <button type="button" className="btn-ghost text-xs" disabled={disabled || pending} onClick={() => { setMsg(null); setEditing(true); }}>Cambiar usuario</button>
          </div>
        )
      )}
      <FormMessage msg={msg} className="mt-3" />
    </div>
  );
}
