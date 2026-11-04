"use client";
import { useId, useState, useTransition } from "react";
import { Icon } from "@/components/app/icons";
import { FormMessage } from "@/components/app/creator/FormMessage";
import { signOut } from "@/app/(auth)/actions";
import { PasswordChange } from "@/components/app/PasswordChange";
import { EmailChange } from "@/components/app/EmailChange";
import { SignOutEverywhere } from "@/components/app/SignOutEverywhere";
import type { Msg } from "@/lib/creator/result";
import { deleteMyAccount } from "./actions";

export { BasicsForm } from "./BasicsForm";
export { ProfileForm } from "./ProfileForm";

export function AccessForms({ email, provider, hasPassword, emailStatus }: { email: string; provider: string; hasPassword: boolean; emailStatus?: "confirmado" | "pendiente" }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <EmailChange email={email} provider={provider} hasPassword={hasPassword} status={emailStatus} />
      <div>
        <p className="label">Contraseña</p>
        <PasswordChange hasPassword={hasPassword} />
      </div>
    </div>
  );
}

/**
 * Baja de la cuenta: reautenticación (contraseña, o haber entrado hace poco si no tiene) y, si queda saldo,
 * que confirme que renuncia a él. Con historial de pagos se anonimiza y se conservan los registros económicos
 * que obliga la ley. En modo vista no se ofrece.
 */
export function DangerZone({ hasPassword, availableLabel, viewing = false }: { hasPassword: boolean; availableLabel: string | null; viewing?: boolean }) {
  const id = useId();
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [acceptLoss, setAcceptLoss] = useState(false);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const ready = confirm === "BORRAR" && (!hasPassword || password.length > 0) && (!availableLabel || acceptLoss);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <form action={signOut}>
          <button className="btn-secondary text-xs"><Icon name="logout" size={14} /> {viewing ? "Volver al admin" : "Cerrar sesión"}</button>
        </form>
        {!open && !viewing && <button type="button" className="btn-ghost text-xs text-danger" onClick={() => setOpen(true)}>Borrar mi cuenta</button>}
      </div>
      {!viewing && <SignOutEverywhere />}
      {open && (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm" role="group" aria-labelledby={`${id}-title`}>
          <p id={`${id}-title`} className="font-semibold">Esto borra tu cuenta y tus datos personales. No se puede deshacer.</p>
          <p className="mt-1 text-subtle">Si ya has cobrado o tienes vídeos aprobados, conservamos esos registros (sin tus datos de contacto) porque la ley obliga a guardar los justificantes de pago. Si tienes un cobro en curso, escríbenos antes. Escribe <strong>BORRAR</strong>{hasPassword ? " y tu contraseña" : ""} para confirmar.{!hasPassword && " Por seguridad, tienes que haber entrado hace menos de 15 minutos."}</p>
          {availableLabel && (
            <label className="mt-3 flex items-start gap-2 rounded-lg bg-black/20 p-3 text-xs">
              <input type="checkbox" className="mt-0.5" checked={acceptLoss} onChange={(e) => setAcceptLoss(e.target.checked)} />
              <span>Tienes <strong>{availableLabel}</strong> disponibles sin cobrar. Si borras la cuenta, renuncias a ese saldo (puedes pedir el cobro antes en Mi dinero).</span>
            </label>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input className="input max-w-40" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="BORRAR" aria-label="Escribe BORRAR para confirmar" />
            {hasPassword && <input type="password" className="input max-w-52" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tu contraseña" aria-label="Tu contraseña actual" autoComplete="current-password" maxLength={200} />}
            <button type="button" className="btn-primary bg-danger text-xs hover:bg-danger" disabled={pending || !ready} onClick={() => start(async () => { const r = await deleteMyAccount({ confirm, password: hasPassword ? password : undefined, accept_balance_loss: acceptLoss }); if (r.ok) window.location.assign(window.location.origin + "/?adios=1"); else setMsg({ ok: false, text: r.error ?? "No se ha podido borrar la cuenta." }); })}>
              {pending ? "Borrando…" : "Borrar definitivamente"}
            </button>
            <button type="button" className="btn-ghost text-xs" onClick={() => setOpen(false)}>Cancelar</button>
          </div>
          <FormMessage msg={msg} />
        </div>
      )}
    </div>
  );
}
