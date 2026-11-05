"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setActiveOrg } from "./actions";

/** Selector de organización para quien pertenece a varias (#147). */
export function OrgSwitcher({ orgs, current, readOnly }: { orgs: { id: string; name: string }[]; current: string; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (orgs.length < 2) return null;
  return (
    <div>
      <label htmlFor="org-switcher" className="mb-1 block px-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/55">Organización</label>
      <select
        id="org-switcher"
        className="input min-h-11 w-full text-sm"
        value={current}
        disabled={pending || readOnly}
        title={readOnly ? "Solo lectura (modo vista)" : undefined}
        onChange={(e) =>
          start(async () => {
            setError(null);
            const r = await setActiveOrg(e.target.value);
            if (!r.ok) setError(r.error ?? "No se ha podido cambiar de organización.");
            if (r.ok) {
              router.push("/app/artista");
              router.refresh();
            }
          })
        }
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
      {error && <p role="alert" className="mt-1 px-1 text-xs text-danger">{error}</p>}
    </div>
  );
}

/** «Cambiar a esta organización» desde una página abierta con ?org= de otra que no es la activa. */
export function SwitchToOrg({ orgId, href, readOnly }: { orgId: string; href: string; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn-secondary min-h-11 text-xs"
        disabled={pending || readOnly}
        title={readOnly ? "Solo lectura (modo vista)" : undefined}
        aria-busy={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const r = await setActiveOrg(orgId);
            if (!r.ok) return setError(r.error ?? "No se ha podido cambiar de organización.");
            router.push(href);
            router.refresh();
          })
        }
      >
        {pending ? "Cambiando…" : "Trabajar con esta organización"}
      </button>
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </>
  );
}
