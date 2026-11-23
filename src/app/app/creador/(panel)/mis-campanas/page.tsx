import Link from "next/link";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { isAppRequest } from "@/lib/in-app";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { creatorTodo } from "@/lib/creator/todo";
import { creatorShareCents } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { reportError } from "@/lib/db";
import { getMyCreator } from "@/lib/creators";
import { recentStrikes } from "@/lib/creator/rules";
import { missingDemographics } from "@/lib/creator/demographics";
import { Notice } from "@/components/app/creator/ui";
import { DemographicsNotice } from "@/components/app/creator/DemographicsNotice";
import { SegmentedTabs, type Segment } from "@/components/app/SegmentedTabs";
import { FormatIcon } from "@/components/app/FormatIcon";
import { Icon } from "@/components/app/icons";
import { CounterActions } from "../avisos/CounterActions";
import { LeaveButton } from "../campanas/[id]/LeaveButton";

export const metadata = { title: "Mis campañas" };

const SEGMENT_IDS = ["solicitudes", "ofertas", "pendientes", "terminadas"] as const;

/** «hace 2 h», «hace 1 día»… */
function since(iso: string | null): string {
  if (!iso) return "";
  const h = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 3600000));
  if (h < 1) return "hace un momento";
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} día${d > 1 ? "s" : ""}`;
}

/** Horas que quedan hasta un plazo (0 si ya pasó). */
const hoursLeft = (iso: string | null) => (iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 3600000)) : null);

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">{children}</p>;
}

/**
 * Mis campañas del creador en la app (especificación del 20/11/2026, fase 1: estructura). Sustituye a la pestaña de
 * Avisos: barra de apartados Solicitudes · Ofertas · Pendientes de publicar · Terminadas, con punto naranja donde hay
 * algo por hacer. El detalle de cada tarjeta (enviar el enlace, boost code, motivo del rechazo, posición en la bolsa)
 * llega en la fase 2; de momento cada tarjeta lleva a la pantalla de siempre.
 */
export default async function MyCampaigns({ searchParams }: { searchParams: Promise<{ apartado?: string }> }) {
  if (!(await isAppRequest())) redirect("/app/creador/videos");
  const s = await requireRole("creator");
  const admin = createAdminClient();
  const supabase = await createClient();
  const [sp, todo, bundle, { data: strikes }, { data: requested, error: e1 }, { data: videos, error: e2 }] = await Promise.all([
    searchParams,
    creatorTodo(s.userId),
    getMyCreator(s.userId),
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
    admin.from("campaign_applications").select("id, campaign_id, proposed_cents, markup_pct, format, created_at").eq("creator_id", s.userId).eq("status", "requested").order("created_at", { ascending: false }).limit(30),
    admin
      .from("campaign_videos")
      .select("id, campaign_id, status, publication_status, views, created_at")
      .eq("creator_id", s.userId)
      .in("status", ["submitted", "approved", "rejected"])
      .is("replaced_by", null)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  if (e1 || e2) reportError("MyCampaigns", e1 ?? e2, { userId: s.userId });

  const counters = todo.filter((t) => t.kind === "counter");
  const toPublish = todo.filter((t) => t.kind === "first" || t.kind === "publish" || t.kind === "failed" || t.kind === "changes");
  // Terminadas: primero lo que está en revisión (enviado, o aprobado y sin verificar la publicación) y después lo cobrado.
  const finished = (videos ?? [])
    .filter((v) => !(v.status === "approved" && (v.publication_status === "pending" || v.publication_status === "failed")))
    .map((v) => ({ ...v, state: v.status === "rejected" ? ("rejected" as const) : v.publication_status === "verified" ? ("paid" as const) : ("review" as const) }))
    .sort((a, b) => (a.state === "review" ? 0 : 1) - (b.state === "review" ? 0 : 1));

  const ids = [...new Set([...todo.filter((t) => t.kind !== "event").map((t) => t.campaignId), ...(requested ?? []).map((a) => a.campaign_id), ...finished.map((v) => v.campaign_id)])];
  const { data: camps } = ids.length ? await admin.from("campaigns").select("id, name, artist_name, formats, content_type").in("id", ids) : { data: [] };
  const camp = (id: string) => camps?.find((c) => c.id === id);
  const head = (id: string, format?: string | null) => {
    const c = camp(id);
    const f = format ?? c?.formats?.[0] ?? c?.content_type;
    return (
      <div className="min-w-0">
        <p className="truncate text-[17px] font-extrabold">{c?.name ?? "Campaña"}</p>
        <p className="mt-0.5 flex items-center gap-1.5 truncate text-sm text-muted">
          {c?.artist_name}
          {f && (
            <>
              <span aria-hidden="true">·</span>
              <FormatIcon format={f} size={15} label />
            </>
          )}
        </p>
      </div>
    );
  };

  const creator = bundle?.creator;
  const recent = recentStrikes(strikes ?? []);
  const initial = SEGMENT_IDS.includes(sp.apartado as (typeof SEGMENT_IDS)[number]) ? sp.apartado : "solicitudes";

  const segments: Segment[] = [
    { id: "solicitudes", label: "Solicitudes" },
    { id: "ofertas", label: "Ofertas", dot: counters.length > 0 },
    { id: "pendientes", label: "Pendientes de publicar", wide: true, dot: toPublish.length > 0 },
    { id: "terminadas", label: "Terminadas" },
  ];

  const solicitudes = (requested ?? []).length ? (
    <>
      <p className="mb-3 text-sm text-muted">Campañas en las que esperas entrar.</p>
      <ul className="space-y-3">
        {(requested ?? []).map((a) => (
          <li key={a.id} className="vz-app-card p-4">
            <Link href={`/app/creador/campanas/${a.campaign_id}`} className="block">{head(a.campaign_id, a.format)}</Link>
            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
              <span className="font-semibold">Pediste {formatMoney(creatorShareCents(a.proposed_cents, a.markup_pct))} · esperando al artista</span>
              <span className="text-muted">Enviada {since(a.created_at)}</span>
            </div>
            {!s.viewingAs && (
              <div className="mt-3">
                <LeaveButton campaignId={a.campaign_id} accepted={false} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  ) : (
    <Empty>Cuando pidas entrar en una campaña, la verás aquí mientras el artista decide.</Empty>
  );

  const ofertas = counters.length ? (
    <ul className="space-y-3">
      {counters.map((t) => {
        const artist = camp(t.campaignId)?.artist_name || "El artista";
        return (
          <li key={t.id} className="vz-app-card p-4">
            <Link href={`/app/creador/campanas/${t.campaignId}`} className="block">{head(t.campaignId)}</Link>
            <p className="vz-app-dark mt-3 px-4 py-3 font-semibold">
              {artist} te ha hecho una contraoferta por {formatMoney(t.cents)}
            </p>
            {t.cents && !s.viewingAs ? <CounterActions campaignId={t.campaignId} cents={t.cents} /> : null}
          </li>
        );
      })}
    </ul>
  ) : (
    <Empty>Si un artista te ofrece otro precio, te llegará aquí para que lo aceptes o lo rechaces.</Empty>
  );

  const pendientes = toPublish.length ? (
    <ul className="space-y-3">
      {toPublish.map((t) => {
        const hours = hoursLeft(t.deadline);
        const rejected = t.kind === "changes" || t.kind === "failed";
        const href = t.kind === "publish" || t.kind === "failed" ? "/app/creador/videos" : `/app/creador/campanas/${t.campaignId}`;
        return (
          <li key={t.id} className="vz-app-card p-4">
            {head(t.campaignId)}
            {rejected ? (
              <div className="mt-3 flex items-center justify-between gap-3">
                <p className="font-bold text-danger">{t.kind === "changes" ? "Han rechazado tu vídeo" : "El enlace no es válido"}</p>
                <Link href={href} className="vz-app-btn vz-app-btn-sm">Revisar</Link>
              </div>
            ) : (
              <>
                {hours !== null && (
                  <div className="vz-app-dark mt-3 px-4 py-3">
                    <p className="flex items-center gap-1.5 text-sm"><Icon name="clock" size={16} /> Te quedan para publicarlo</p>
                    <p className="mt-1 text-3xl font-extrabold tabular-nums">{hours} h</p>
                  </div>
                )}
                <Link href={href} className="vz-app-btn mt-3 w-full">{t.kind === "first" ? "Subir vídeo" : "Enviar vídeo"}</Link>
              </>
            )}
            <Link href={`/app/creador/campanas/${t.campaignId}`} className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink">Ver requisitos de la campaña</Link>
          </li>
        );
      })}
    </ul>
  ) : (
    <Empty>Cuando un artista te acepte, aquí verás cuánto tiempo te queda para publicar.</Empty>
  );

  const terminadas = finished.length ? (
    <ul className="space-y-3">
      {finished.map((v) => (
        <li key={v.id} className="vz-app-card p-4">
          <Link href={`/app/creador/campanas/${v.campaign_id}`} className="block">{head(v.campaign_id)}</Link>
          <div className="mt-3 flex items-center justify-between gap-3 text-sm">
            {v.state === "review" ? <span className="vz-app-tag vz-app-tag-review">En revisión</span> : v.state === "paid" ? <span className="vz-app-tag vz-app-tag-ok">Cobrado</span> : <span className="vz-app-tag vz-app-tag-danger">Rechazado</span>}
            {v.views != null && v.state === "paid" && <span className="text-muted tabular-nums">{v.views.toLocaleString("es-ES")} views</span>}
          </div>
        </li>
      ))}
    </ul>
  ) : (
    <Empty>Aquí verás tus vídeos enviados: primero los que están en revisión y después los cobrados.</Empty>
  );

  return (
    <>
      <h1 className="vz-app-h1 mb-5">Mis campañas</h1>
      {recent.length > 0 && (
        <div className="mb-5">
          <Notice tone={recent.length >= 3 ? "danger" : "warn"} title={`Tienes ${recent.length} aviso${recent.length > 1 ? "s" : ""} en los últimos 90 días (con 3 revisamos tu cuenta)`} action={<Link href="/app/creador/cuenta#avisos" className="btn-secondary text-xs">Ver avisos</Link>}>
            Último: {recent[0].reason}
          </Notice>
        </div>
      )}
      {creator && missingDemographics(creator) && !s.viewingAs && <div className="mb-5"><DemographicsNotice /></div>}
      <SegmentedTabs label="Apartados de Mis campañas" segments={segments} initial={initial} panels={[solicitudes, ofertas, pendientes, terminadas]} />
    </>
  );
}
