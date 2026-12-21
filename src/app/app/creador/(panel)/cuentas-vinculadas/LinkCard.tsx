"use client";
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
 * lee el perfil y la cuenta queda conectada con sus cifras. «Actualizar cifras» vuelve a leerlo, como mucho una vez cada
 * 7 días (C4 de la auditoría de Joan: `nextRefresh`, cuándo se podrá; las cifras también se leen solas); «Cambiar
 * usuario» conecta otro (no mientras la cuenta esté en uso en una campaña: lo comprueba el servidor).
 */
export function LinkCard({ platform, account, disabled, nextRefresh = null, every = "cada semana" }: { platform: PlatformInfo; account: CreatorAccount | null; disabled?: boolean; nextRefresh?: string | null; every?: string }) {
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
        // La acción ya devuelve la pantalla al día (revalidatePath): sin router.refresh(), que la pedía otra vez (revisión de la app, 11/12/2026).
      } else setMsg({ ok: false, text: r.error ?? "No se ha podido leer el perfil." });
    });

  return (
    <div className="vz-app-card px-4 py-5 md:px-5">
      <div className="flex items-center gap-3">
        <span className="vz-app-dark flex h-14 w-14 shrink-0 items-center justify-center !rounded-full" style={{ color: platform.color.toLowerCase() === "#ffffff" || platform.color.toLowerCase() === "#000000" ? undefined : platform.color }}>
          <Icon name={platform.icon} size={24} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-extrabold leading-tight tracking-tight">{connected ? `@${account.handle}` : platform.label}</p>
          <p className="truncate text-[13px] text-muted">{connected ? platform.label : "Sin conectar"}</p>
        </div>
        {connected ? <span className="vz-app-tag vz-app-tag-ok shrink-0"><Icon name="check" size={12} /> Conectada</span> : <span className="vz-app-tag shrink-0">Sin conectar</span>}
      </div>

      {connected && (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-[14px] bg-[var(--segment)] px-4 py-3"><dt className="text-[13px] text-muted">Seguidores</dt><dd className="text-xl font-extrabold tabular-nums tracking-tight">{formatNumber(account.followers)}</dd></div>
            <div className="rounded-[14px] bg-[var(--segment)] px-4 py-3"><dt className="text-[13px] text-muted">Mediana de views (30 días)</dt><dd className="text-xl font-extrabold tabular-nums tracking-tight">{formatNumber(account.median_views_30d)}</dd></div>
          </dl>
          {account.measured_at && <p className="mt-2 text-xs text-muted">Cifras del {formatDateEs(account.measured_at)}. Se actualizan solas {every}{nextRefresh ? `; podrás leerlas a mano a partir del ${formatDateEs(nextRefresh)}` : ""}.</p>}
        </>
      )}

      {editing ? (
        <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); if (handle.trim()) run(handle); }}>
          <label htmlFor={`${id}-handle`} className="label">Tu usuario de {platform.label}</label>
          <input id={`${id}-handle`} className="input" placeholder={platform.placeholder} value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="off" disabled={disabled || pending} />
          <button type="submit" className="vz-app-btn w-full" disabled={disabled || pending || !handle.trim()}>{pending ? "Leyendo perfil…" : "Conectar"}</button>
          {pending && <p className="text-center text-xs text-muted">Puede tardar hasta un minuto.</p>}
          {connected && !pending && <button type="button" className="vz-app-btn-ghost w-full" onClick={() => setEditing(false)}>Cancelar</button>}
        </form>
      ) : (
        connected && (
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <button type="button" className="vz-app-btn-ghost w-full" disabled={disabled || pending || !!nextRefresh} onClick={() => run(account.handle)}>
              <Icon name="refresh" size={18} className={pending ? "animate-spin" : ""} /> {pending ? "Leyendo perfil…" : "Actualizar cifras"}
            </button>
            <button type="button" className="vz-app-btn-ghost w-full" disabled={disabled || pending} onClick={() => { setMsg(null); setEditing(true); }}>Cambiar usuario</button>
          </div>
        )
      )}
      <FormMessage msg={msg} className="mt-3 text-center text-sm" />
    </div>
  );
}
