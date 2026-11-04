"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Organization } from "@/lib/database.types";
import { requestTeammate, updateMyOrg } from "../actions";

type Msg = { ok: boolean; text: string } | null;

/** Solo los campos que se editan: nada interno (service_pct, created_by…) viaja al navegador (#72). */
export type OrgEditable = Pick<Organization, "id" | "name" | "spotify_url" | "instagram_url" | "tiktok_url" | "website" | "contact_email" | "contact_phone" | "fiscal_name" | "fiscal_id" | "fiscal_address">;

export function OrgDataForm({ org }: { org: OrgEditable }) {
  const router = useRouter();
  const [v, setV] = useState({
    name: org.name,
    spotify_url: org.spotify_url ?? "",
    instagram_url: org.instagram_url ?? "",
    tiktok_url: org.tiktok_url ?? "",
    website: org.website ?? "",
    contact_email: org.contact_email ?? "",
    contact_phone: org.contact_phone ?? "",
    fiscal_name: org.fiscal_name ?? "",
    fiscal_id: org.fiscal_id ?? "",
    fiscal_address: org.fiscal_address ?? "",
  });
  const set = (p: Partial<typeof v>) => setV((x) => ({ ...x, ...p }));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  const field = (k: keyof typeof v, label: string, type = "text", placeholder?: string) => (
    <div>
      <label className="label" htmlFor={k}>{label}</label>
      <input id={k} type={type} className="input" value={v[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<typeof v>)} placeholder={placeholder} />
    </div>
  );
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await updateMyOrg({ org_id: org.id, ...v });
          setMsg(r.ok ? { ok: true, text: "Guardado." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) router.refresh();
        });
      }}
    >
      <div className="sm:col-span-2">{field("name", "Nombre")}</div>
      {field("contact_email", "Email de contacto", "email")}
      {field("contact_phone", "Teléfono")}
      {field("website", "Web", "text", "https://")}
      {field("spotify_url", "Spotify", "text", "https://open.spotify.com/…")}
      {field("instagram_url", "Instagram", "text", "https://instagram.com/…")}
      {field("tiktok_url", "TikTok", "text", "https://tiktok.com/@…")}
      <div className="sm:col-span-2 mt-2 border-t border-white/10 pt-3"><p className="text-xs font-semibold uppercase tracking-wide text-white/45">Facturación</p></div>
      {field("fiscal_name", "Razón social")}
      {field("fiscal_id", "CIF / NIF")}
      <div className="sm:col-span-2">{field("fiscal_address", "Dirección")}</div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={pending}>{pending ? "Guardando…" : "Guardar"}</button>
        {msg && <p className={`text-sm ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
      </div>
    </form>
  );
}

export function RequestTeammate({ orgId }: { orgId: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await requestTeammate({ org_id: orgId, name, email });
          setMsg(r.ok ? { ok: true, text: "Pedido. Viralizamos le dará acceso y le mandará el enlace." } : { ok: false, text: r.error ?? "Error" });
          if (r.ok) {
            setName("");
            setEmail("");
          }
        });
      }}
    >
      <input className="input" placeholder="Nombre" value={name} onChange={(e) => setName(e.target.value)} required />
      <input className="input" type="email" placeholder="email@ejemplo.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <button className="btn-secondary text-xs" disabled={pending}>{pending ? "…" : "Pedir acceso"}</button>
      {msg && <p className={`text-xs sm:col-span-3 ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}
    </form>
  );
}
