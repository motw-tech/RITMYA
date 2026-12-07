"use client";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Icon } from "@/components/app/icons";
import { pushEnabled } from "@/lib/app-client";
import { askPushPermission } from "@/components/app/PushRegistration";
import { nativePushReady } from "@/lib/native";

const STEPS = [
  "Ves las campañas de los artistas.",
  "Propones tu precio y el formato de tu vídeo.",
  "El artista acepta o te hace una contraoferta, y tienes 3 días para publicar.",
  "Publicas, te lo aprueban y cobras. Si tu vídeo es de los mejores, te llevas un extra de la bolsa de premios.",
];

/**
 * «Así funciona RITMYA» (especificación, onboarding C_OnbComo): justo después de crear la cuenta, el vídeo explicativo
 * (si hay uno en Admin → Panel de creador) y los 4 pasos; «Empezar» lleva al paso 1.
 */
export function HowItWorks({ videoUrl, onStart }: { videoUrl: string | null; onStart: () => void }) {
  return (
    <div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-brand">Bienvenido</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Así funciona RITMYA</h1>
      {videoUrl && (
        <video src={videoUrl} controls playsInline preload="metadata" className="mt-5 aspect-video w-full rounded-2xl bg-black object-cover" />
      )}
      <ol className="mt-5 space-y-3">
        {STEPS.map((t, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-extrabold text-[#160804]">{i + 1}</span>
            <span className="pt-1 text-[15px] text-white/85">{t}</span>
          </li>
        ))}
      </ol>
      <button type="button" onClick={onStart} className="vz-auth-primary mt-7 min-h-[52px] text-base">Empezar</button>
    </div>
  );
}

const noSubscribe = () => () => {};

/**
 * «Listo» (especificación, onboarding C_OnbListo): ya está dentro; tarjeta para activar las notificaciones (pide el
 * permiso del sistema en la app), el perfil en revisión, los datos para cobrar cuando quiera cobrar y «Ver campañas».
 */
export function OnboardingDone() {
  const [push, setPush] = useState<"idle" | "asking" | "granted" | "denied">("idle");
  const inPushApp = useSyncExternalStore(noSubscribe, () => pushEnabled(navigator.userAgent), () => false);
  // Una build de Android sin Firebase no puede tener push: sin la tarjeta, en vez de mandar a los ajustes del móvil, que
  // no servirían de nada (L-A4 del code review final). En iOS, nativePushReady() es siempre true.
  const [pushReady, setPushReady] = useState(false);
  useEffect(() => {
    if (!inPushApp) return;
    let live = true;
    void nativePushReady().then((ready) => {
      if (live) setPushReady(ready);
    });
    return () => {
      live = false;
    };
  }, [inPushApp]);
  const canPush = inPushApp && pushReady;
  return (
    <div>
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-brand">Listo</p>
      <h1 className="mt-2 text-3xl font-extrabold tracking-tight">Ya estás dentro</h1>
      {canPush && (
        <div className="mt-5 rounded-2xl bg-[#14213d] p-5">
          <p className="flex items-center gap-2 text-lg font-extrabold"><Icon name="bell" size={20} /> Activa las notificaciones</p>
          <p className="mt-1 text-sm text-white/75">Te avisamos cuando un artista acepte tu propuesta, te haga una contraoferta o se acabe tu plazo.</p>
          {push === "granted" ? (
            <p className="mt-3 text-sm font-semibold text-[#7ee2a8]">Notificaciones activadas</p>
          ) : push === "denied" ? (
            <p className="mt-3 text-sm text-white/75">Puedes activarlas cuando quieras en los ajustes de tu móvil.</p>
          ) : (
            <button type="button" className="vz-auth-primary mt-4 min-h-[52px] text-base" disabled={push === "asking"} onClick={async () => { setPush("asking"); setPush((await askPushPermission()) ? "granted" : "denied"); }}>
              {push === "asking" ? "Un momento…" : "Activar notificaciones"}
            </button>
          )}
        </div>
      )}
      <ul className="mt-5 divide-y divide-white/10 rounded-2xl border border-white/10 text-[15px]">
        <li className="flex items-center justify-between gap-3 px-4 py-3.5"><span>Perfil</span><span className="rounded-full bg-[#ffe58a] px-2.5 py-0.5 text-xs font-bold text-[#4a3700]">En revisión</span></li>
        <li className="flex items-center justify-between gap-3 px-4 py-3.5"><span>Datos para cobrar</span><span className="text-white/65">Cuando quieras cobrar</span></li>
      </ul>
      <Link href="/app/creador/campanas" className="vz-auth-primary mt-7 min-h-[52px] text-base">Ver campañas</Link>
    </div>
  );
}
