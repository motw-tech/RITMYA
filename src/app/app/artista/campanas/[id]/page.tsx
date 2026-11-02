import Link from "next/link";
import { notFound } from "next/navigation";
import { Banner, Notice, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { CAMPAIGN_STATUS } from "@/lib/org-types";
import { formatEur, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { Decide } from "./Decide";

export default async function ArtistCampaignDetail({ params }: { params: Promise<{ id: string }> }) {
  const s = await requireRole("artist");
  const { id } = await params;
  const bundle = await getMyOrg(s.userId);
  if (!bundle) notFound();
  const supabase = await createClient();
  const { data: c } = await supabase.from("campaigns").select("*").eq("id", id).eq("org_id", bundle.org.id).maybeSingle();
  if (!c) notFound();
  const { data: apps } = await supabase.from("campaign_applications").select("*").eq("campaign_id", c.id).order("created_at");
  // Nombres y cifras de los creadores aceptados (ficha mínima, con clave de servicio: la RLS no deja leer fichas ajenas).
  const admin = createAdminClient();
  const ids = (apps ?? []).map((a) => a.creator_id);
  const [{ data: creators }, { data: accounts }] = await Promise.all([
    ids.length ? admin.from("creators").select("user_id, display_name, avatar_url, niches").in("user_id", ids) : Promise.resolve({ data: [] as never[] }),
    ids.length ? admin.from("creator_accounts").select("*").in("creator_id", ids) : Promise.resolve({ data: [] as never[] }),
  ]);
  const st = CAMPAIGN_STATUS[c.status];
  const accepted = (apps ?? []).filter((a) => a.status === "accepted");
  const waiting = (apps ?? []).filter((a) => a.status === "requested");

  return (
    <>
      <Banner icon="campaigns" title={c.name} subtitle={[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "Campaña"} action={<span className={`rounded-full px-3 py-1 text-xs font-semibold ${st.tone}`}>{st.label}</span>} />
      {c.status === "pending_approval" && (
        <div className="mb-6">
          <Notice tone="warn" title="Esta campaña espera tu aprobación">Revisa el brief, el presupuesto y las fechas. Si falta algo, escríbelo en los detalles antes de aprobar.</Notice>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="money" label="Presupuesto" value={c.budget_cents ? formatEur(c.budget_cents) : "—"} tone="brand" />
        <Tile icon="sparkles" label="Por vídeo" value={c.price_per_video_cents ? formatEur(c.price_per_video_cents) : "Precio de cada creador"} />
        <Tile icon="referrals" label="Creadores dentro" value={accepted.length} hint={`${waiting.length} esperando · máx. ${c.max_creators ?? "sin límite"}`} />
        <Tile icon="clock" label="Fechas" value={c.start_date ? new Date(c.start_date).toLocaleDateString("es-ES") : "—"} hint={c.end_date ? `hasta ${new Date(c.end_date).toLocaleDateString("es-ES")}` : undefined} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-6">
          <Panel>
            <SectionTitle icon="videos">Brief para los creadores</SectionTitle>
            <div className="flex gap-4">
              {c.cover_url && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.cover_url} alt="" className="h-28 w-28 shrink-0 rounded-xl object-cover" />
              )}
              <div className="min-w-0 flex-1 text-sm">
                {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="mb-2 inline-flex items-center gap-1 text-brand hover:underline">🎵 Abrir el sound en TikTok</a>}
                <p className="whitespace-pre-wrap text-white/75">{c.brief || "Sin brief todavía."}</p>
              </div>
            </div>
          </Panel>
          <Panel>
            <SectionTitle icon="check">Tu decisión</SectionTitle>
            <Decide campaignId={c.id} status={c.status} note={c.org_note ?? ""} />
          </Panel>
        </div>
        <Panel>
          <SectionTitle icon="referrals" aside={`${accepted.length} dentro`}>Creadores</SectionTitle>
          {accepted.length ? (
            <ul className="divide-y divide-white/10 text-sm">
              {accepted.map((a) => {
                const cr = creators?.find((x) => x.user_id === a.creator_id);
                const main = primaryAccount((accounts ?? []).filter((x) => x.creator_id === a.creator_id));
                return (
                  <li key={a.id} className="flex items-center gap-3 py-2.5">
                    {cr?.avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={cr.avatar_url} alt="" className="h-9 w-9 rounded-full object-cover" />
                    ) : (
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(cr?.display_name ?? "C")[0]}</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">{cr?.display_name ?? "Creador"}</p>
                      <p className="truncate text-xs text-white/50">{main ? `@${main.handle} · ${formatNumber(main.median_views_30d)} views medias` : ""}{cr?.niches?.length ? ` · ${cr.niches.join(", ")}` : ""}</p>
                    </div>
                    {main?.url && <a href={main.url} target="_blank" rel="noreferrer" className="text-xs text-brand hover:underline">Ver perfil</a>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-white/50">{c.status === "pending_approval" ? "Cuando apruebes la campaña, los creadores podrán apuntarse y Viralizamos seleccionará los que mejor encajen." : "Todavía no hay creadores dentro. Viralizamos los selecciona entre los que se apuntan."}</p>
          )}
          {waiting.length > 0 && <p className="mt-3 text-xs text-white/45">{waiting.length} creador{waiting.length > 1 ? "es" : ""} más han pedido entrar; Viralizamos los revisa.</p>}
          <Link href="/app/artista/campanas" className="btn-ghost mt-4 text-xs">← Todas las campañas</Link>
        </Panel>
      </div>
    </>
  );
}
