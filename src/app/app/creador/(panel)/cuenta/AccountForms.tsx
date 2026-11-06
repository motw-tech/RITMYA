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
 * Baja de la cuenta: reautenticación (contraseña, o haber entrado hace poco si no tiene). Con saldo sin cobrar
 * (disponible o pendiente, también por debajo del mínimo de cobro) se muestra el importe y hay que confirmarlo
 * expresamente (#310, D1-2): se envía ese importe y el servidor solo sigue si coincide. Lo mismo con vídeos aprobados
 * sin pagar, que con la baja ya no se pagan (`confirmCents` = saldo + esos vídeos). Con historial de pagos se
 * anonimiza y se conservan los registros económicos que obliga la ley. En modo vista no se ofrece. Con un cobro en
 * curso (`openPayout`) la baja no se puede hacer (removeCreatorAccount la para): se avisa y el botón queda desactivado.
 */
export function DangerZone({ hasPassword, balance, confirmCents = balance?.cents ?? 0, awaiting = null, lostBonus = null, viewing = false, openPayout = false }: { hasPassword: boolean; balance: { cents: number; label: string; available: string; pending: string } | null; confirmCents?: number; awaiting?: string | null; lostBonus?: string | null; viewing?: boolean; openPayout?: boolean }) {
  const id = useId();
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [open, setOpen] = useState(false);
  const [leaveBalance, setLeaveBalance] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const ready = (!confirmCents || leaveBalance) && confirm === "BORRAR" && (!hasPassword || password.length > 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <form action={signOut}>
          <button className="btn-secondary text-xs"><Icon name="logout" size={14} /> {viewing ? "Volver al admin" : "Cerrar sesión"}</button>
        </form>
        {!open && !viewing && <button type="button" className="btn-ghost text-xs text-danger" disabled={openPayout} aria-describedby={openPayout ? `${id}-payout` : undefined} onClick={() => setOpen(true)}>Borrar mi cuenta</button>}
      </div>
      {openPayout && !viewing && <p id={`${id}-payout`} className="text-xs text-subtle">Tienes un cobro en curso: no puedes borrar la cuenta hasta que te lo paguemos. Si lo necesitas antes, escríbenos a hola@viralizamos.es.</p>}
      {!viewing && <SignOutEverywhere />}
      {open && (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm" role="group" aria-labelledby={`${id}-title`}>
          <p id={`${id}-title`} className="font-semibold">Esto borra tu cuenta y tus datos personales. No se puede deshacer.</p>
          <p className="mt-1 text-subtle">Si ya has cobrado o tienes vídeos aprobados, conservamos esos registros (sin tus datos de contacto) porque la ley obliga a guardar los justificantes de pago. Si tienes un cobro en curso, escríbenos antes. Escribe <strong>BORRAR</strong>{hasPassword ? " y tu contraseña" : ""} para confirmar.{!hasPassword && " Por seguridad, tienes que haber entrado hace menos de 15 minutos."}</p>
          {(awaiting || lostBonus) && (
            <div className="mt-3 space-y-2 rounded-lg bg-black/20 p-3 text-xs">
              {awaiting && <p>Tienes <strong>{awaiting}</strong> en vídeos aprobados que aún no se han pagado (sin publicar, con el enlace pendiente de verificar o esperando el pago). Si borras la cuenta, no se pagan: espera a tenerlos en tu saldo si quieres cobrarlos.</p>}
              {lostBonus && <p>Pierdes <strong>{lostBonus}</strong> de bonus por vídeo en juego (campañas anteriores): al borrar la cuenta se anulan.</p>}
            </div>
          )}
          {balance && (
            <div className="mt-3 space-y-2 rounded-lg bg-black/20 p-3 text-xs">
              <p>
                Tienes <strong>{balance.label}</strong> sin cobrar ({balance.available} disponibles y {balance.pending} pendientes). Lo mejor es pedir el cobro en <a href="/app/creador/dinero" className="underline">Mi dinero</a> antes de borrar la cuenta; si no llegas al mínimo o parte está pendiente, puedes esperar o escribirnos.
              </p>
              <p>
                Si la borras igualmente, ese saldo no se pierde: conservamos tus datos de cobro (IBAN) y el registro de lo que te debemos, pero ya no podrás entrar a pedirlo. Para cobrarlo tendrás que escribirnos a hola@viralizamos.es.
              </p>
            </div>
          )}
          {confirmCents > 0 && (
            <label className="mt-3 flex items-start gap-2 text-xs">
              <input type="checkbox" className="mt-0.5" checked={leaveBalance} onChange={(e) => setLeaveBalance(e.target.checked)} />
              <span>
                {balance ? <>Entiendo que borro la cuenta con <strong>{balance.label}</strong> sin cobrar</> : <>Entiendo que borro la cuenta</>}
                {awaiting ? <> y que pierdo <strong>{awaiting}</strong> de vídeos aprobados sin pagar</> : null}.
              </span>
            </label>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input className="input max-w-40" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="BORRAR" aria-label="Escribe BORRAR para confirmar" />
            {hasPassword && <input type="password" className="input max-w-52" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Tu contraseña" aria-label="Tu contraseña actual" autoComplete="current-password" maxLength={200} />}
            <button type="button" className="btn-primary bg-danger text-xs hover:bg-danger" disabled={pending || !ready} onClick={() => start(async () => { const r = await deleteMyAccount({ confirm, password: hasPassword ? password : undefined, confirmBalanceCents: confirmCents > 0 && leaveBalance ? confirmCents : undefined }); if (r.ok) window.location.assign(window.location.origin + "/?adios=1"); else setMsg({ ok: false, text: r.error ?? "No se ha podido borrar la cuenta." }); })}>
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
