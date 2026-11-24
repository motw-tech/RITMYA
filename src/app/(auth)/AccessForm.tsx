"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { CARD } from "./card";
import { FormMessage } from "./ui";
import { LoginForm } from "./entrar/LoginForm";
import { RegisterForm, type SignupOptions } from "./registro/RegisterForm";
import type { AuthContent } from "@/lib/auth-providers";
import { AppWelcome } from "./AppWelcome";

export type AccessTab = "login" | "signup";

const TABS: { id: AccessTab; label: string; path: string }[] = [
  { id: "login", label: "Entrar", path: "/entrar" },
  { id: "signup", label: "Crear cuenta", path: "/registro" },
];

/**
 * Entrar y crear cuenta en una sola tarjeta con dos pestañas. Sin ?next=, ?error=, ?salida= ni /registro se ve antes
 * el titular grande con el botón «ENTRAR». Al cambiar de pestaña la URL pasa a /entrar o /registro (con la misma
 * query: ?ref=, ?tipo=, ?next=) para que recargar o compartir abra la misma pestaña. El email escrito se conserva.
 */
export function AccessForm({
  tab: initialTab,
  auth,
  next,
  inApp,
  openCard,
  errorHint,
  notice,
  signup,
}: {
  tab: AccessTab;
  auth: AuthContent;
  next: string;
  inApp: boolean;
  openCard: boolean;
  errorHint?: string;
  notice?: string;
  signup: SignupOptions;
}) {
  const [open, setOpen] = useState(openCard);
  const [tab, setTab] = useState<AccessTab>(initialTab);
  const [email, setEmail] = useState("");
  // «¿Eres artista o sello? Entra aquí» en el Inicio de la app: abre Crear cuenta como artista.
  const [kind, setKind] = useState(signup.initialKind);
  const tabRefs = useRef<Record<AccessTab, HTMLButtonElement | null>>({ login: null, signup: null });

  const select = (t: AccessTab, focus = false) => {
    setTab(t);
    if (focus) tabRefs.current[t]?.focus();
    const path = TABS.find((x) => x.id === t)!.path;
    if (window.location.pathname !== path) window.history.replaceState(null, "", `${path}${window.location.search}`);
  };

  if (!open && inApp) {
    return (
      <AppWelcome
        auth={auth}
        next={next}
        onEmail={() => { setKind("creator"); setOpen(true); select("signup"); }}
        onArtist={() => { setKind("artist"); setOpen(true); select("signup"); }}
        onLogin={() => { setOpen(true); select("login"); }}
      />
    );
  }

  if (!open) {
    return (
      <div className="vz-auth-card w-full max-w-xl text-center">
        <h1 className="font-display text-5xl font-extrabold uppercase leading-[0.95] tracking-tight sm:text-7xl">
          {auth.headline}
          <br />
          <span className="text-brand">{auth.highlight}</span>
        </h1>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-9 inline-flex items-center gap-2 rounded-2xl border-4 border-black/60 bg-brand px-10 py-4 text-lg font-extrabold uppercase tracking-wide text-white shadow-[0_0_0_2px_rgba(255,255,255,.08),0_18px_40px_rgba(0,0,0,.5)] transition hover:brightness-110 active:scale-[.98]"
        >
          {auth.cta_label}
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
        <p className="mt-6 text-sm text-white/75">
          ¿No tienes cuenta?{" "}
          <Link
            href="/registro"
            className="font-semibold text-brand hover:underline"
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              setOpen(true);
              select("signup");
            }}
          >
            Regístrate
          </Link>
        </p>
      </div>
    );
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = TABS.findIndex((x) => x.id === tab);
    const to = e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    select(TABS[to].id, true);
  };

  return (
    <div className={CARD}>
      <div role="tablist" aria-label="Acceso" className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1 text-sm" onKeyDown={onKeyDown}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              tabRefs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => select(t.id)}
            className={`min-h-10 rounded-lg px-3 py-2 font-semibold transition ${tab === t.id ? "bg-white text-black" : "text-white/70 hover:text-white"}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {(notice || errorHint) && (
        <div className="mt-4">
          <FormMessage error={errorHint} info={notice} />
        </div>
      )}

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="mt-5">
        {tab === "login" ? (
          <LoginForm next={next} auth={auth} inApp={inApp} email={email} setEmail={setEmail} />
        ) : (
          <RegisterForm key={kind} auth={auth} email={email} setEmail={setEmail} {...signup} initialKind={kind} inApp={inApp} />
        )}
      </div>
    </div>
  );
}
