/**
 * Lo nativo de la app (Capacitor, build 5+): vibración (Haptics), barra de estado (StatusBar) y pantalla de arranque
 * (SplashScreen). En el navegador, o en una build sin el plugin, no hace nada: cada llamada mira antes si el plugin
 * existe en la app y nunca lanza. Se habla con los plugins por el puente de Capacitor con los tipos mínimos que se
 * usan (como PushRegistration), sin cargar sus paquetes en la web.
 */
import { Capacitor, registerPlugin } from "@capacitor/core";

interface HapticsPlugin {
  impact(o: { style: "LIGHT" | "MEDIUM" | "HEAVY" }): Promise<void>;
  notification(o: { type: "SUCCESS" | "WARNING" | "ERROR" }): Promise<void>;
  selectionChanged(): Promise<void>;
}
interface StatusBarPlugin {
  /** DARK = texto claro (fondos oscuros); LIGHT = texto oscuro (fondos claros). */
  setStyle(o: { style: "DARK" | "LIGHT" }): Promise<void>;
  setBackgroundColor(o: { color: string }): Promise<void>;
}
interface SplashScreenPlugin {
  hide(o?: { fadeOutDuration?: number }): Promise<void>;
}
interface RitmyaNativePlugin {
  pushAvailable(): Promise<{ available: boolean }>;
}

const Haptics = registerPlugin<HapticsPlugin>("Haptics");
const StatusBar = registerPlugin<StatusBarPlugin>("StatusBar");
const SplashScreen = registerPlugin<SplashScreenPlugin>("SplashScreen");
const RitmyaNative = registerPlugin<RitmyaNativePlugin>("RitmyaNative");

/** ¿Estamos dentro de la app y tiene este plugin? (en el navegador, nunca). */
function has(plugin: string): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable(plugin);
  } catch {
    return false;
  }
}

const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);

export type HapticKind = "tap" | "select" | "success" | "warning" | "error";

/**
 * Vibración corta para las acciones importantes: «tap» al tocar una pestaña o un botón principal, «select» al cambiar
 * de apartado, «success» / «warning» / «error» con el resultado de una acción.
 */
export function haptic(kind: HapticKind = "tap"): void {
  if (!has("Haptics")) return;
  try {
    if (kind === "tap") quiet(Haptics.impact({ style: "LIGHT" }));
    else if (kind === "select") quiet(Haptics.selectionChanged());
    else quiet(Haptics.notification({ type: kind === "success" ? "SUCCESS" : kind === "warning" ? "WARNING" : "ERROR" }));
  } catch {
    /* sin vibración */
  }
}

/** Barra de estado según el fondo de la pantalla: «light» (Papel, texto oscuro) o «dark» (negro, texto claro). */
export function setStatusBar(background: "light" | "dark"): void {
  if (!has("StatusBar")) return;
  try {
    quiet(StatusBar.setStyle({ style: background === "light" ? "LIGHT" : "DARK" }));
    // Solo Android pinta el fondo de la barra (en iOS la web va por debajo).
    if (Capacitor.getPlatform() === "android") quiet(StatusBar.setBackgroundColor({ color: background === "light" ? "#fbf8f3" : "#0c0c0e" }));
  } catch {
    /* nada */
  }
}

/** Quita la pantalla de arranque en cuanto la web ha pintado (capacitor.config.ts deja un tope de 4 s). */
export function hideSplash(): void {
  if (!has("SplashScreen")) return;
  try {
    quiet(SplashScreen.hide({ fadeOutDuration: 200 }));
  } catch {
    /* nada */
  }
}

/**
 * ¿Puede este dispositivo registrarse para push? En Android, solo si la build lleva Firebase (google-services.json):
 * sin él, registrar cerraría la app. En iOS (sin el plugin RitmyaNative), siempre.
 */
export async function nativePushReady(): Promise<boolean> {
  if (!has("RitmyaNative")) return true;
  try {
    return (await RitmyaNative.pushAvailable()).available;
  } catch {
    return false;
  }
}
