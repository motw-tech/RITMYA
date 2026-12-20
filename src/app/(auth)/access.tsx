import { redirect } from "next/navigation";
import { AccessForm, type AccessTab } from "./AccessForm";
import { canPreviewDrafts, getAuthContent } from "@/lib/config";
import { getEnabledProviders } from "@/lib/auth-settings";
import { visibleProviders } from "@/lib/auth-providers";
import { authCodeEs } from "@/lib/auth-errors";
import { safeNext } from "@/lib/safe-next";
import { getSession } from "@/lib/auth";
import { REF_RE, referralCodeInfo } from "@/lib/referrals";
import { isAppRequest } from "@/lib/in-app";

export type AccessParams = { next?: string; error?: string; salida?: string; adios?: string; ref?: string; tipo?: string };

/**
 * Pantalla única de acceso: /entrar abre la pestaña «Entrar» y /registro la de «Crear cuenta» (las dos URLs siguen
 * valiendo). `?next=` (validado) es el destino al entrar; `?error=` un código conocido del enlace o de OAuth;
 * `?salida=1` viene de «Cerrar sesión» y `?adios=1` de borrar la cuenta dentro de la app (UI-6: antes la app cargaba la
 * portada de la web); `?ref=` el código de invitación y `?tipo=artista` abre el alta de artista.
 */
export async function AccessScreen({ tab, params }: { tab: AccessTab; params: AccessParams }) {
  const { next: rawNext, error, salida, adios, ref, tipo } = params;
  const next = safeNext(rawNext);
  const goodbye = adios === "1";
  const partialSignOut = salida === "parcial";
  const signedOut = salida === "1" || partialSignOut || goodbye;
  // Con sesión válida, directamente al destino pedido. Salvo un admin en la vista previa de borradores (Admin → Registro
  // y acceso → «Vista previa del borrador»): ve la pantalla de acceso con los borradores en vez de volver a su panel.
  // Tras «Cerrar sesión» (?salida=1) tampoco: esta página puede pintarse en la misma petición que la acción, con el
  // usuario de antes aún en la caché de la petición, y volvería al panel en vez de enseñar el aviso.
  // Con la misma regla que el panel (getSession: a los admins los valida getUser contra Auth): con getAuthClaims, un admin
  // con la sesión revocada pero el token aún sin caducar iba de /entrar al panel y del panel a /entrar sin fin.
  if (!error && !signedOut && (await getSession()) && !(await canPreviewDrafts())) redirect(next);
  const candidate = ref && REF_RE.test(ref) ? ref.toLowerCase() : undefined;
  const [cfg, enabled, refInfo, inApp] = await Promise.all([getAuthContent(), getEnabledProviders(), referralCodeInfo(candidate), isAppRequest()]);
  // Solo los proveedores que Supabase tiene activados (si no se puede comprobar, todos) y Apple delante si hay otros.
  const auth = { ...cfg, providers: visibleProviders(cfg.providers, enabled) };
  // Solo mensajes conocidos: nunca se pinta texto que venga en la URL.
  const errorHint = error ? (authCodeEs(error) ?? authCodeEs("enlace")) : undefined;
  // "Vienes invitado" solo si el código existe de verdad. Enlace de otra cuenta de artista: el alta va directa a
  // «Soy artista o sello» (sus referidos son de artistas).
  const byOrg = refInfo?.kind === "org";
  return (
    <AccessForm
      tab={tab}
      auth={auth}
      next={next}
      inApp={inApp}
      // En la app, el Inicio (AppWelcome) sale también con ?next= (al abrirla sin sesión se llega con /entrar?next=…).
      openCard={tab === "signup" || (!!rawNext && !inApp) || !!error || signedOut}
      errorHint={errorHint}
      notice={goodbye ? "Tu cuenta se ha borrado. Gracias por haber estado en Ritmya." : partialSignOut ? "Hemos cerrado la sesión en este dispositivo, pero no hemos podido confirmar el cierre en los demás. Entra y vuelve a intentarlo desde Mi cuenta." : signedOut ? "Has cerrado sesión." : undefined}
      signup={{
        refCode: refInfo ? candidate : undefined,
        invitedBy: refInfo?.kind === "team" || byOrg ? refInfo.label : undefined,
        artistOnly: byOrg,
        initialKind: byOrg || tipo === "artista" ? "artist" : "creator",
      }}
    />
  );
}
