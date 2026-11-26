import type { Metadata } from "next";
import Link from "next/link";
import { CARD } from "../../card";
import { ConfirmLinkForm, ResendForm } from "./forms";
import { safeNext } from "@/lib/safe-next";
import { getAuthUser } from "@/lib/auth";
import { accountHintSecret, accountIdWith, maskEmail, readAccountHintWith } from "@/lib/account-hint";

export const metadata: Metadata = { title: "Confirmar", robots: { index: false, follow: false } };

const TYPES = ["signup", "invite", "magiclink", "recovery", "email_change", "email"] as const;
type LinkType = (typeof TYPES)[number];

const TITLES: Record<LinkType, { title: string; text: string; button: string }> = {
  signup: { title: "Confirma tu cuenta", text: "Pulsa el botón para confirmar tu email y entrar en Ritmya.", button: "Confirmar y entrar" },
  email: { title: "Confirma tu cuenta", text: "Pulsa el botón para confirmar tu email y entrar en Ritmya.", button: "Confirmar y entrar" },
  invite: { title: "Tu acceso a Ritmya", text: "Te han dado acceso a Ritmya. Pulsa el botón para entrar.", button: "Entrar" },
  magiclink: { title: "Entrar en Ritmya", text: "Pulsa el botón para entrar en tu cuenta.", button: "Entrar" },
  recovery: { title: "Recupera tu contraseña", text: "Pulsa el botón para continuar y crear una contraseña nueva.", button: "Continuar" },
  email_change: { title: "Confirma tu nuevo email", text: "Pulsa el botón para confirmar el cambio de email.", button: "Confirmar el cambio" },
};

/**
 * Dos usos:
 * - Con `token_hash` (enlaces de acceso del admin, invitaciones y plantillas de email de Supabase): página intermedia.
 *   El enlace solo se gasta al pulsar el botón, así que los robots que previsualizan enlaces no lo consumen.
 * - Sin él: "Revisa tu correo" tras registrarse, con reenvío del email.
 */
export default async function ConfirmarPage({ searchParams }: { searchParams: Promise<{ email?: string; token_hash?: string; type?: string; next?: string; cuenta?: string; cf?: string }> }) {
  const sp = await searchParams;
  const type = TYPES.find((t) => t === sp.type);
  if (sp.token_hash && type) {
    const t = TITLES[type];
    const tokenHash = sp.token_hash.slice(0, 200);
    // Solo si el enlace lo generamos nosotros: la cuenta enmascarada ("m***@dominio.com") va firmada y atada a este
    // token (account-hint). Los enlaces de las plantillas de Supabase no la llevan y no se enseña nada.
    let hint: { masked: string; id: string } | null = null;
    try {
      hint = readAccountHintWith(accountHintSecret(), tokenHash, sp.cuenta, sp.cf);
    } catch {
      hint = null;
    }
    const account = hint?.masked;
    // Si en este navegador ya hay otra cuenta abierta, se avisa antes de sustituirla (verifyEmailLink la sustituye).
    let openAccount: string | undefined;
    if (hint) {
      const user = await getAuthUser();
      if (user?.email && accountIdWith(accountHintSecret(), user.email) !== hint.id) openAccount = maskEmail(user.email);
    }
    return (
      <div className={CARD}>
        <h1 className="au-title font-display text-2xl font-extrabold uppercase tracking-tight">{t.title}</h1>
        <p className="mt-2 text-sm au-muted text-white/75">{t.text}</p>
        {account && (
          <p className="mt-3 au-note rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm">
            Vas a entrar como <strong className="au-fg text-white">{account}</strong>
          </p>
        )}
        {openAccount && (
          <p className="mt-3 au-note rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm">
            Ahora tienes abierta la cuenta <strong className="au-fg text-white">{openAccount}</strong>; al continuar entrarás con otra.
          </p>
        )}
        <ConfirmLinkForm tokenHash={tokenHash} type={type} next={safeNext(sp.next)} button={t.button} />
        <p className="mt-4 text-xs au-muted text-white/65">Si no has pedido este enlace, cierra esta página: no pasa nada.</p>
      </div>
    );
  }

  // Solo un email con forma de email: la página no pinta texto libre de la URL.
  const email = sp.email && sp.email.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(sp.email) ? sp.email : undefined;
  return (
    <div className={CARD}>
      <h1 className="au-title text-2xl font-bold">Revisa tu correo</h1>
      <p className="mt-2 text-sm au-muted text-white/75">
        Si el email no tenía cuenta, te hemos enviado un enlace de confirmación{email ? ` a ${email}` : ""}. Ábrelo para activar tu cuenta y continuar.
      </p>
      <p className="mt-3 text-xs au-muted text-white/65">Si no lo ves en unos minutos, mira en spam o promociones, o pide que te lo reenviemos.</p>
      <ResendForm email={email} />
      <p className="mt-5 text-sm au-muted text-white/75">
        ¿Ya tenías cuenta?{" "}
        <Link href="/entrar" className="au-link font-semibold text-brand hover:underline">
          Entra
        </Link>{" "}
        o{" "}
        <Link href="/recuperar" className="au-link font-semibold text-brand hover:underline">
          recupera tu contraseña
        </Link>
        .
      </p>
    </div>
  );
}
