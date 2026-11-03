import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { Proposal } from "./ApplyButton";

export default async function CreatorCampaigns() {
  const s = await requireRole("creator");
  const [bundle, supabase] = await Promise.all([getMyCreator(s.userId), createClient()]);
  const approved = bundle?.creator.review_status === "approved";
  const [{ data: campaigns }, { data: apps }] = await Promise.all([
    supabase.from("campaigns").select("*").in("status", ["approved", "active"]).order("created_at", { ascending: false }),
    supabase.from("campaign_applications").select("*").eq("creator_id", s.userId),
  ]);
  const list = campaigns ?? [];
  return (
    <>
      <Banner icon="campaigns" title="Nuestras" highlight="campañas" subtitle="Canciones que buscan creadores como tú. Tú propones tu precio por vídeo; el artista lo acepta o te hace una contraoferta." />
      {!approved && (
        <div className="mb-6">
          <Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas, pero para proponer tu precio necesitamos aprobar tu perfil primero.</Notice>
        </div>
      )}
      {list.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => {
            const app = apps?.find((a) => a.campaign_id === c.id) ?? null;
            return (
              <article key={c.id} className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-surface">
                <div className="relative aspect-[16/9] bg-gradient-to-br from-brand/30 to-black/40">
                  {c.cover_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.cover_url} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <div className="flex h-full items-center justify-center text-4xl">🎵</div>
                  )}
                  <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white backdrop-blur">{c.status === "active" ? "En marcha" : "Nueva"}</span>
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <p className="font-semibold">{c.name}</p>
                  <p className="text-xs text-white/50">{[c.artist_name, c.song_title].filter(Boolean).join(" – ") || "—"}</p>
                  <p className="mt-2 line-clamp-3 text-xs text-white/65">{c.brief || "Sin brief publicado todavía."}</p>
                  <div className="mt-2 flex flex-wrap gap-x-3 text-[11px] text-white/50">
                    {(c.suggested_min_cents || c.suggested_max_cents) && <span>Orientación: {c.suggested_min_cents ? formatEur(c.suggested_min_cents) : "—"} – {c.suggested_max_cents ? formatEur(c.suggested_max_cents) : "—"} por vídeo</span>}
                    {c.end_date && <span>hasta el {new Date(c.end_date).toLocaleDateString("es-ES")}</span>}
                    {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">Escuchar el sound</a>}
                  </div>
                  <div className="mt-auto pt-4">
                    <Proposal
                      campaignId={c.id}
                      app={app}
                      canApply={approved}
                      reason={approved ? undefined : "Perfil pendiente de aprobar"}
                      suggestedCents={bundle?.creator.price_cents ?? bundle?.creator.suggested_price_cents ?? null}
                      minCents={c.suggested_min_cents}
                      maxCents={c.suggested_max_cents}
                      creatorPct={Number(c.creator_pct)}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="campaigns" title="Todavía no hay campañas abiertas" text="Estamos cerrando las primeras con artistas y sellos. Te avisamos por email y aquí en cuanto haya una que encaje con tu contenido." />
      )}
    </>
  );
}
