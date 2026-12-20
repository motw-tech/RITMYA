import "server-only";
import { PageTitle } from "@/components/app/creator/ui";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { creatorTodo, type CreatorTodoItem } from "@/lib/creator/todo";
import { creatorShareCents } from "@/lib/economics";
import { formatMoney } from "@/lib/pricing";
import { formatDateTimeEs } from "@/lib/dates";
import { reportError } from "@/lib/db";
import type { Database } from "@/lib/database.generated";
import { CounterActions } from "./CounterActions";

type Notification = Database["public"]["Tables"]["creator_notifications"]["Row"];

/** Punto de color de cada pendiente (diseño del 19/11/2026). */
const DOT = { amber: "bg-[#d98a1c]", brand: "bg-brand", navy: "bg-foreground", ok: "bg-ok", danger: "bg-danger", gray: "bg-foreground/30" } as const;
type Dot = keyof typeof DOT;

interface Pending {
  key: string;
  dot: Dot;
  kicker: string;
  title: string;
  text: string;
  href: string;
  counter?: { campaignId: string; cents: number };
}

/** «Ahora», «2 h», «Ayer», «3 d» o la fecha. */
function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return mins < 2 ? "Ahora" : `${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h`;
  const d = Math.round(h / 24);
  if (d === 1) return "Ayer";
  if (d < 7) return `${d} d`;
  return formatDateTimeEs(iso).split(",")[0];
}

/** Color del punto de un aviso: verde lo bueno (aprobado, aceptado, cobrado), rojo lo malo, naranja lo nuevo. */
function noticeDot(n: Notification): Dot {
  if (/rechaz|baja|cancel|suspend|aviso de|penaliz/i.test(n.title)) return "danger";
  if (/aprobad|aceptad|pagad|cobro|dentro|bienvenid/i.test(n.title)) return "ok";
  return n.read_at ? "gray" : "brand";
}

/**
 * Avisos en la app (diseño del 19/11/2026): «Pendientes» —lo que le toca (creatorTodo: contraofertas, primer vídeo,
 * publicar, cambios, eventos) más lo que espera de otros (propuestas enviadas y vídeos en revisión)— y «Recientes»,
 * los avisos de creator_notifications (lo mismo que le llega por email).
 */
export async function AppNotices({ userId, items, review, top, readOnly = false }: { userId: string; items: Notification[]; review: { status: string | null; note: string | null; rejectedFinal: boolean }; /** Avisos de cuenta bajo el título (penalizaciones, datos que faltan). */ top?: React.ReactNode; /** Viendo como el creador (admin): sin botones de aceptar o rechazar. */ readOnly?: boolean }) {
  const admin = createAdminClient();
  const [todo, { data: requested, error: e1 }, { data: inReview, error: e2 }] = await Promise.all([
    creatorTodo(userId),
    admin.from("campaign_applications").select("id, campaign_id, proposed_cents, markup_pct, created_at").eq("creator_id", userId).eq("status", "requested").order("created_at", { ascending: false }).limit(20),
    admin.from("campaign_videos").select("id, campaign_id, created_at").eq("creator_id", userId).eq("status", "submitted").order("created_at", { ascending: false }).limit(20),
  ]);
  if (e1 || e2) reportError("AppNotices", e1 ?? e2, { userId });
  const counters = todo.filter((t) => t.kind === "counter");
  const ids = [...new Set([...todo.filter((t) => t.kind !== "event").map((t) => t.campaignId), ...(requested ?? []).map((a) => a.campaign_id), ...(inReview ?? []).map((v) => v.campaign_id)])];
  const [{ data: camps }, { data: counterApps }] = await Promise.all([
    ids.length ? admin.from("campaigns").select("id, name, artist_name").in("id", ids) : Promise.resolve({ data: [] as { id: string; name: string; artist_name: string | null }[] }),
    counters.length ? admin.from("campaign_applications").select("id, proposed_cents, markup_pct").in("id", counters.map((t) => t.id)) : Promise.resolve({ data: [] as { id: string; proposed_cents: number | null; markup_pct: number | null }[] }),
  ]);
  const titleOf = (id: string, fallback = "Campaña") => {
    const c = camps?.find((x) => x.id === id);
    return [c?.name ?? fallback, c?.artist_name].filter(Boolean).join(" · ");
  };
  const deadline = (t: CreatorTodoItem) => (t.deadline ? ` · antes del ${formatDateTimeEs(t.deadline)}` : "");

  const pending: Pending[] = [];
  if (review.status === "rejected" && !review.rejectedFinal) pending.push({ key: "review", dot: "danger", kicker: "Tu perfil", title: "Necesitamos cambios en tu perfil", text: review.note || "Revisa tu cuenta y vuelve a enviarla.", href: "/app/creador/cuenta" });
  if (review.status === "pending") pending.push({ key: "review", dot: "amber", kicker: "Tu perfil", title: "Perfil en revisión", text: "Comprobamos que tu cuenta es real. Te avisamos en menos de 24 h.", href: "/app/creador/cuenta" });
  for (const t of todo) {
    const title = t.kind === "event" ? t.campaignName : titleOf(t.campaignId, t.campaignName);
    if (t.kind === "counter") {
      const a = counterApps?.find((x) => x.id === t.id);
      const asked = a ? creatorShareCents(a.proposed_cents, a.markup_pct) : null;
      pending.push({ key: `c:${t.id}`, dot: "amber", kicker: "Contraoferta", title, text: `El artista te ofrece ${formatMoney(t.cents)}${asked != null ? ` en vez de ${formatMoney(asked)}` : ""}${t.deadline ? `. Responde antes del ${formatDateTimeEs(t.deadline)}` : ""}`, href: `/app/creador/campanas/${t.campaignId}`, counter: t.cents ? { campaignId: t.campaignId, cents: t.cents } : undefined });
    } else if (t.kind === "first") pending.push({ key: `f:${t.id}`, dot: "brand", kicker: "Te toca", title, text: `Sube tu vídeo${deadline(t)}`, href: `/app/creador/campanas/${t.campaignId}` });
    else if (t.kind === "publish") pending.push({ key: `p:${t.id}`, dot: "brand", kicker: "Publica tu vídeo", title, text: `Publícalo y pega el enlace${deadline(t)}`, href: "/app/creador/videos" });
    else if (t.kind === "failed") pending.push({ key: `x:${t.id}`, dot: "danger", kicker: "Enlace no válido", title, text: "Revisa la publicación y pega el enlace de nuevo", href: "/app/creador/videos" });
    else if (t.kind === "changes") pending.push({ key: `ch:${t.id}`, dot: "amber", kicker: "Cambios pedidos", title, text: "Sube una nueva versión de tu vídeo", href: `/app/creador/campanas/${t.campaignId}` });
    else if (t.kind === "event") pending.push({ key: `e:${t.id}`, dot: "ok", kicker: "Evento", title, text: t.deadline ? `Te han aceptado · ${formatDateTimeEs(t.deadline)}` : "Te han aceptado", href: `/app/creador/eventos/${t.campaignId}` });
  }
  for (const a of requested ?? []) pending.push({ key: `r:${a.id}`, dot: "brand", kicker: "Esperando al artista", title: titleOf(a.campaign_id), text: `Propuesta de ${formatMoney(creatorShareCents(a.proposed_cents, a.markup_pct))} enviada`, href: `/app/creador/campanas/${a.campaign_id}` });
  for (const v of inReview ?? []) pending.push({ key: `v:${v.id}`, dot: "navy", kicker: "Vídeo en revisión", title: titleOf(v.campaign_id), text: "El artista y Ritmya lo están revisando", href: `/app/creador/campanas/${v.campaign_id}` });

  return (
    <>
      <PageTitle title="Avisos" subtitle="Lo que pasa con tus propuestas, tus vídeos, tus campañas y tu perfil." />
      {top}

      <div className="mb-3 flex items-center justify-between">
        <h2 className="vz-app-h2">Pendientes</h2>
        {pending.length > 0 && <span className="min-w-7 rounded-full bg-brand px-2 text-center text-sm font-bold leading-7 text-on-brand">{pending.length}</span>}
      </div>
      {pending.length ? (
        <ul className="vz-app-list mb-7">
          {pending.map((p) => (
            <li key={p.key} className="px-4 py-4">
              <Link href={p.href} className="block">
                <p className="vz-app-kicker vz-app-kicker-muted flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${DOT[p.dot]}`} aria-hidden="true" />{p.kicker}</p>
                <p className="mt-1.5 font-bold">{p.title}</p>
                <p className="mt-0.5 text-[15px] text-muted">{p.text}</p>
              </Link>
              {p.counter && !readOnly && <CounterActions campaignId={p.counter.campaignId} cents={p.counter.cents} />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="vz-app-card mb-7 px-5 py-6 text-center text-[15px] text-muted">Nada pendiente. Cuando un artista responda a tu propuesta o tengas que subir un vídeo, lo verás aquí.</p>
      )}

      <h2 className="vz-app-h2 mb-3">Recientes</h2>
      {items.length ? (
        <ul className="vz-app-list">
          {items.map((n) => {
            const body = (
              <div className="flex items-start gap-3 px-4 py-3.5">
                <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOT[noticeDot(n)]}`} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{!n.read_at && <span className="sr-only">Nuevo: </span>}{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-sm text-muted">{n.body}</p>}
                </div>
                <span className="shrink-0 text-xs text-muted">{ago(n.created_at)}</span>
              </div>
            );
            return <li key={n.id}>{n.href?.startsWith("/app/creador") ? <Link href={n.href} className="block">{body}</Link> : body}</li>;
          })}
        </ul>
      ) : (
        <p className="vz-app-card px-5 py-6 text-center text-[15px] text-muted">Aquí verás cuando acepten tu propuesta, revisen tus vídeos o haya campañas nuevas.</p>
      )}
    </>
  );
}
