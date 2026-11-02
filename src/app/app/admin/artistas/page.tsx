import Link from "next/link";
import { Empty, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { AccessLinkButton } from "./AccessLinkButton";

const TYPE: Record<string, string> = { independent: "Artista", manager: "Manager", label: "Sello", brand: "Marca" };

export default async function AdminArtists() {
  await requireRole("admin");
  const admin = createAdminClient();
  const { data: artists } = await admin.from("artists").select("*").order("created_at", { ascending: false }).limit(200);
  const ids = (artists ?? []).map((a) => a.user_id);
  const emails = new Map<string, string>();
  if (ids.length) {
    const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
    for (const u of data?.users ?? []) if (ids.includes(u.id)) emails.set(u.id, u.email ?? "");
  }
  return (
    <>
      <PageTitle title="Artistas y sellos" intro="Los artistas y sellos no se registran solos: los da de alta tu equipo de ventas aquí y reciben un enlace de acceso." actions={<Link href="/app/admin/artistas/nuevo" className="btn-primary">+ Nuevo artista</Link>} />
      {!artists?.length ? (
        <Empty title="Todavía no hay artistas registrados" />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr><th className="px-4 py-3">Nombre</th><th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Enlaces</th><th className="px-4 py-3">Facturación</th><th className="px-4 py-3">Alta</th><th className="px-4 py-3">Acceso</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {artists.map((a) => (
                <tr key={a.user_id}>
                  <td className="px-4 py-3 font-medium">{a.artist_name || "(sin nombre)"}</td>
                  <td className="px-4 py-3">{TYPE[a.type]}</td>
                  <td className="px-4 py-3">{emails.get(a.user_id) ?? ""}</td>
                  <td className="px-4 py-3 text-xs">
                    {a.spotify_url && <a className="mr-2 text-brand hover:underline" href={a.spotify_url} target="_blank" rel="noreferrer">Spotify</a>}
                    {a.instagram_url && <a className="mr-2 text-brand hover:underline" href={a.instagram_url} target="_blank" rel="noreferrer">Instagram</a>}
                    {a.tiktok_url && <a className="text-brand hover:underline" href={a.tiktok_url} target="_blank" rel="noreferrer">TikTok</a>}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted">{a.fiscal_name ? `${a.fiscal_name} · ${a.fiscal_id ?? ""}` : "—"}</td>
                  <td className="px-4 py-3 text-xs text-muted">{new Date(a.created_at).toLocaleDateString("es-ES")}</td>
                  <td className="px-4 py-3">
                    <AccessLinkButton email={emails.get(a.user_id) ?? ""} name={a.artist_name || ""} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
