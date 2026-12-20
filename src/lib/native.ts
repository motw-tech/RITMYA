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
  selectionStart(): Promise<void>;
  selectionChanged(): Promise<void>;
  selectionEnd(): Promise<void>;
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
  /** Android (builds con el código del code review final; las anteriores rechazan la llamada): color de las franjas detrás de la barra de estado y de la de gestos (#rrggbb). */
  setBars(o: SystemBarColors): Promise<void>;
}

/** Colores de lo que hay detrás de la barra de estado (top) y de la de gestos (bottom) en Android, en #rrggbb. */
export interface SystemBarColors {
  top: string;
  bottom: string;
}

/** Fondos de las pantallas de la app: Papel (panel) y negro (Inicio, Crear cuenta, acceso). */
export const PAPER = "#fbf8f3";
export const INK = "#0c0c0e";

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
    // selectionChanged solo vibra entre selectionStart y selectionEnd (en iOS el generador no existe hasta entonces):
    // antes se llamaba suelto y nunca vibraba (revisión de la app, 11/12/2026).
    else if (kind === "select") quiet(Haptics.selectionStart().then(() => Haptics.selectionChanged()).then(() => Haptics.selectionEnd()));
    else quiet(Haptics.notification({ type: kind === "success" ? "SUCCESS" : kind === "warning" ? "WARNING" : "ERROR" }));
  } catch {
    /* sin vibración */
  }
}

/**
 * Barra de estado según el fondo de la pantalla: «light» (Papel, texto oscuro) o «dark» (negro, texto claro).
 * En Android, `bars` pinta además lo que se ve detrás de la barra de estado y de la de gestos (de borde a borde en
 * Android 15+, donde StatusBar.setBackgroundColor ya no hace nada): la cabecera arriba y la barra de pestañas abajo.
 */
export function setStatusBar(background: "light" | "dark", bars?: SystemBarColors): void {
  const android = (() => {
    try {
      return Capacitor.getPlatform() === "android";
    } catch {
      return false;
    }
  })();
  if (android && has("RitmyaNative")) {
    try {
      quiet(RitmyaNative.setBars(bars ?? { top: background === "light" ? PAPER : INK, bottom: background === "light" ? PAPER : INK }));
    } catch {
      /* build sin setBars */
    }
  }
  if (!has("StatusBar")) return;
  try {
    quiet(StatusBar.setStyle({ style: background === "light" ? "LIGHT" : "DARK" }));
    // Android 14 y anteriores: el fondo de la barra (en iOS la web va por debajo).
    if (android) quiet(StatusBar.setBackgroundColor({ color: bars?.top ?? (background === "light" ? PAPER : INK) }));
  } catch {
    /* nada */
  }
}

/**
 * Color CSS calculado (getComputedStyle) a #rrggbb, sin la transparencia: «rgb(…)», «rgba(…)» o «color(srgb …)».
 * null si es transparente o con otro formato (quien llama usa su color por defecto).
 */
export function cssColorToHex(css: string | null | undefined): string | null {
  if (!css) return null;
  const hex = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, "0");
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i.exec(css.trim());
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i.exec(css.trim());
  const m = rgb ?? srgb;
  if (!m) return null;
  const alpha = m[4] === undefined ? 1 : m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4]);
  if (!(alpha > 0)) return null;
  const k = rgb ? 1 : 255;
  return `#${hex(Number(m[1]) * k)}${hex(Number(m[2]) * k)}${hex(Number(m[3]) * k)}`;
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
 * ¿Tiene esta vista el plugin de notificaciones? Un user agent «RitmyaApp/4+» no basta (APP-03 de la auditoría del
 * 17/12/2026): sin el puente nativo, cada llamada al plugin falla con «not implemented on web».
 */
export function pushPluginAvailable(): boolean {
  return has("PushNotifications");
}

/**
 * ¿Puede este dispositivo registrarse para push? Solo con el plugin (pushPluginAvailable) y, en Android, solo si la
 * build lleva Firebase (google-services.json): sin él, registrar cerraría la app. En iOS (sin RitmyaNative), siempre.
 */
export async function nativePushReady(): Promise<boolean> {
  if (!pushPluginAvailable()) return false;
  if (!has("RitmyaNative")) return true;
  try {
    return (await RitmyaNative.pushAvailable()).available;
  } catch {
    return false;
  }
}
