"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { registerPlugin } from "@capacitor/core";
import { pushEnabled, pushTarget } from "@/lib/app-client";
import { registerPushDevice } from "@/lib/push/actions";
import { nativePushReady } from "@/lib/native";

/**
 * Notificaciones push en la app (iOS desde la build 4 por APNs; Android por FCM, ver capacitor.config.ts). Fuera de la
 * app no hace nada.
 * - Pide permiso la primera vez que se abre el panel; si ya se dio, solo vuelve a registrar el iPhone (el token puede
 *   cambiar) y lo guarda para la cuenta con la sesión abierta (registerPushDevice).
 * - Al tocar una notificación, abre la ruta que trae (`href`, siempre del panel).
 * El plugin es nativo (@capacitor/push-notifications en la app); aquí solo se habla con él por el puente de Capacitor,
 * con los tipos mínimos que se usan.
 */

type PermissionState = "prompt" | "prompt-with-rationale" | "granted" | "denied";
type Listener = { remove: () => Promise<void> };
interface PushPlugin {
  checkPermissions(): Promise<{ receive: PermissionState }>;
  requestPermissions(): Promise<{ receive: PermissionState }>;
  register(): Promise<void>;
  addListener(event: "registration", fn: (t: { value: string }) => void): Promise<Listener>;
  addListener(event: "registrationError", fn: (e: { error: string }) => void): Promise<Listener>;
  addListener(event: "pushNotificationActionPerformed", fn: (a: { notification: { data?: Record<string, unknown> } }) => void): Promise<Listener>;
}

const PushNotifications = registerPlugin<PushPlugin>("PushNotifications");

/**
 * Pide el permiso de notificaciones al tocar «Activar notificaciones» (final del onboarding) y, si lo da, registra el
 * iPhone (el token llega al listener de PushRegistration). true si quedan activadas; fuera de la app, false.
 */
export async function askPushPermission(): Promise<boolean> {
  if (!pushEnabled(navigator.userAgent) || !(await nativePushReady())) return false;
  try {
    let { receive } = await PushNotifications.checkPermissions();
    if (receive === "prompt" || receive === "prompt-with-rationale") ({ receive } = await PushNotifications.requestPermissions());
    if (receive !== "granted") return false;
    await PushNotifications.register();
    return true;
  } catch {
    return false;
  }
}

export default function PushRegistration() {
  const router = useRouter();
  useEffect(() => {
    if (!pushEnabled(navigator.userAgent)) return;
    let cancelled = false;
    const listeners: Promise<Listener>[] = [
      PushNotifications.addListener("registration", ({ value }) => void registerPushDevice(value).catch(() => undefined)),
      PushNotifications.addListener("registrationError", ({ error }) => console.warn("[push] registro:", error)),
      PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
        const to = pushTarget(notification.data);
        if (to) router.push(to);
      }),
    ];
    (async () => {
      try {
        // Android sin Firebase en la build: registrar cerraría la app.
        if (!(await nativePushReady())) return;
        let { receive } = await PushNotifications.checkPermissions();
        // En el onboarding lo pide su botón «Activar notificaciones» al final; si se pedía aquí, al entrar, el botón ya
        // no preguntaba nada (auditoría post-Joan).
        const asks = !window.location.pathname.startsWith("/app/creador/onboarding");
        if (asks && (receive === "prompt" || receive === "prompt-with-rationale")) ({ receive } = await PushNotifications.requestPermissions());
        if (!cancelled && receive === "granted") await PushNotifications.register();
      } catch (e) {
        console.warn("[push]", e);
      }
    })();
    return () => {
      cancelled = true;
      listeners.forEach((l) => void l.then((x) => x.remove()).catch(() => undefined));
    };
  }, [router]);
  return null;
}
