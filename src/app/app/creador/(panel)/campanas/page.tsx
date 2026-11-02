import { Banner, EmptyState, Notice } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { formatEur } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";
import { ApplyButton } from "./ApplyButton";

export default async function CreatorCampaigns() {
  const s = await requireRole("creator");
  const [bundle, supabase] = await Promise.all([getMyCreator(s.userId), createClient()]);
  const approved = bundle?.creator.review_status === "approved";
  const [{ data: campaigns }, { data: apps }] = await Promise.all([
    supabase.from("campaigns").select("*").in("status", ["approved", "active"]).order("created_at", { ascending: false }),
    supabase.from("campaign_applications").select("campaign_id, status").eq("creator_id", s.userId),
  ]);
  const mine = (id: string) => apps?.find((a) => a.campaign_id === id)?.status ?? null;
  const list = campaigns ?? [];
  return (
    <>
      <Banner icon="campaigns" title="Nuestras" highlight="campañas" subtitle="Canciones que buscan creadores como tú. Precio fijo por vídeo aprobado, bonus si lo petas." />
      {!approved && (
        <div className="mb-6">
          <Notice tone="warn" title="Tu perfil aún no está aprobado">Puedes ver las campañas, pero para apuntarte necesitamos aprobar tu perfil primero.</Notice>
        </div>
      )}
      {list.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((c) => {
            const st = mine(c.id);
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
                  <div className="mt-auto flex items-end justify-between gap-2 pt-4">
                    <div className="text-xs text-white/60">
                      <p><strong className="text-base text-white">{c.price_per_video_cents ? formatEur(c.price_per_video_cents) : formatEur(bundle?.creator.price_cents ?? null)}</strong> por vídeo aprobado</p>
                      {c.end_date && <p>hasta el {new Date(c.end_date).toLocaleDateString("es-ES")}</p>}
                      {c.sound_url && <a href={c.sound_url} target="_blank" rel="noreferrer" className="text-brand hover:underline">Escuchar el sound</a>}
                    </div>
                    <ApplyButton campaignId={c.id} status={st} canApply={approved} reason={approved ? undefined : "Perfil pendiente de aprobar"} />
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
