import Link from "next/link";
import { Banner, EmptyState, Panel, SectionTitle, Tile } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { VIDEO_STATUS, split } from "@/lib/economics";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { VideoSubmit } from "./VideoSubmit";

export default async function CreatorVideos() {
  const s = await requireRole("creator");
  const supabase = await createClient();
  const [{ data: apps }, { data: videos }] = await Promise.all([
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId).eq("status", "accepted"),
    supabase.from("campaign_videos").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
  ]);
  const ids = (apps ?? []).map((a) => a.campaign_id);
  const { data: campaigns } = ids.length ? await supabase.from("campaigns").select("*").in("id", ids) : { data: [] as never[] };
  const active = (campaigns ?? []).filter((c) => c.status === "active" || c.status === "approved");
  const approvedCount = (videos ?? []).filter((v) => v.status === "approved").length;
  const earned = (videos ?? []).filter((v) => v.status === "approved").reduce((a, v) => a + split(v.price_cents ?? 0, Number(v.creator_pct ?? 0), 0).creator_net_cents, 0);

  return (
    <>
      <Banner icon="videos" title="Mis" highlight="vídeos" subtitle="Sube cada vídeo a su campaña. El artista lo aprueba, pide cambios o lo rechaza; al aprobarlo, el dinero pasa a tu saldo." />
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="campaigns" label="Campañas en las que estás" value={active.length} />
        <Tile icon="check" label="Vídeos aprobados" value={approvedCount} hint={`${(videos ?? []).filter((v) => v.status === "submitted").length} en revisión`} tone="ok" />
        <Tile icon="money" label="Ganado con vídeos" value={formatEur(earned)} tone="brand" />
      </div>

      {active.length ? (
        <div className="mt-6 space-y-6">
          {active.map((c) => {
            const app = apps?.find((a) => a.campaign_id === c.id);
            const sp = split(app?.agreed_cents ?? 0, Number(c.creator_pct), 0);
            const mine = (videos ?? []).filter((v) => v.campaign_id === c.id);
            return (
              <Panel key={c.id}>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <SectionTitle icon="campaigns">{c.name}</SectionTitle>
                    <p className="text-xs text-white/55">{[c.artist_name, c.song_title].filter(Boolean).join(" – ")} · acordado <strong className="text-white">{formatEur(app?.agreed_cents ?? null)}</strong> por vídeo → cobras <strong className="text-ok">{formatEur(sp.creator_net_cents)}</strong> ({Number(c.creator_pct)} % comisión){c.sound_url ? <> · <a href={c.sound_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">sound</a></> : null}</p>
                  </div>
                  <VideoSubmit campaignId={c.id} userId={s.userId} compact={mine.length > 0} />
                </div>
                {c.brief && <p className="mb-3 whitespace-pre-wrap rounded-lg bg-white/[.03] p-3 text-xs text-white/65">{c.brief}</p>}
                {mine.length ? (
                  <ul className="divide-y divide-white/10 text-sm">
                    {mine.map((v) => {
                      const vs = VIDEO_STATUS[v.status];
                      return (
                        <li key={v.id} className="flex flex-wrap items-center gap-3 py-2.5">
                          <Icon name="videos" size={18} className="text-white/40" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate">{v.video_url ? <a href={v.video_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">{v.video_url}</a> : "Archivo subido para revisión"}</p>
                            <p className="text-xs text-white/50">{new Date(v.created_at).toLocaleString("es-ES")}{v.caption ? ` · «${v.caption}»` : ""}{v.org_comment ? ` · Comentario del artista: ${v.org_comment}` : ""}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${vs.tone}`}>{vs.label}</span>
                          {v.status === "approved" && <span className="text-xs font-semibold text-ok">+{formatEur(split(v.price_cents ?? 0, Number(v.creator_pct ?? 0), 0).creator_net_cents)}</span>}
                          {v.status === "changes_requested" && <VideoSubmit campaignId={c.id} userId={s.userId} resubmitOf={v.id} compact />}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </Panel>
            );
          })}
        </div>
      ) : (
        <div className="mt-6">
          <EmptyState icon="videos" title="Aún no estás dentro de ninguna campaña" text="Cuando el artista acepte tu propuesta de precio, aquí podrás subir tus vídeos y seguir su aprobación." action={<Link href="/app/creador/campanas" className="btn-primary">Ver campañas</Link>} />
        </div>
      )}
    </>
  );
}
