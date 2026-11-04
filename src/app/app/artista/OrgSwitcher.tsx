"use client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { setActiveOrg } from "./actions";

/** Selector de organización para quien pertenece a varias (#147). */
export function OrgSwitcher({ orgs, current, readOnly }: { orgs: { id: string; name: string }[]; current: string; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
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
            const r = await setActiveOrg(e.target.value);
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
    </div>
  );
}
