import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/app/icons";
import { Banner, LinkRow, Notice, Panel, SectionTitle, StatusPill, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { getMoneySummary, getVideoTotals } from "@/lib/money";
import { cpmMedianFor, formatMoney, formatNumber } from "@/lib/pricing";
import { tierRangesFor } from "@/lib/cpm-tiers";
import { rangeText } from "@/lib/campaign-formats";
import { platformLabel } from "@/lib/platforms";
import { createClient } from "@/lib/supabase/server";
import { creatorTodo, type CreatorTodoItem } from "@/lib/creator/todo";
import { ageEs, formatDateTimeEs } from "@/lib/dates";
import { isRejectedFinal } from "@/lib/creator/server";
import { recentStrikes } from "@/lib/creator/rules";
import { missingDemographics } from "@/lib/creator/demographics";
import { DemographicsNotice } from "@/components/app/creator/DemographicsNotice";
import { isAppRequest } from "@/lib/in-app";

export const metadata = { title: "Inicio" };

export default async function CreatorHome() {
  // En la app no hay Inicio (diseño del 19/11/2026): se abre en Campañas y lo pendiente está en Avisos.
  if (await isAppRequest()) redirect("/app/creador/campanas");
  const s = await requireRole("creator");
  const supabase = await createClient();
  const [bundle, panel, todo, money, totals, { data: strikes }] = await Promise.all([
    getMyCreator(s.userId),
    getPanelContent(),
    creatorTodo(s.userId),
    getMoneySummary(s.userId),
    getVideoTotals(s.userId),
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
  ]);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  const main = primaryAccount(accounts);
  const fiscal = (creator.fiscal ?? null) as { tax_id?: string } | null;
  const name = creator.display_name || s.profile.full_name || "";
  const suspended = creator.review_status === "suspended";
  // «rejected» sin rejected_final = cambios pedidos (puede reenviar); con él, rechazo definitivo (D1-1).
  const rejectedFinal = isRejectedFinal(creator);
  const changesRequested = creator.review_status === "rejected" && !rejectedFinal;
  // Avisos que cuentan para los 3 (misma ventana de 90 días que issue_strike, D1-5).
  const recent = recentStrikes(strikes ?? []);

  // Lo que puede pedir por vídeo según su tramo de views (19/11/2026), el mismo rango que en el asistente y al proponer.
  const ranges = tierRangesFor(cpmMedianFor(accounts, "tiktok"));

  // Para empezar (reunión del 09/11/2026): sin vinculación ni estadísticas; los datos de cobro solo hacen falta para cobrar.
  const checklist = [
    {
      done: creator.review_status === "approved",
      label: "Perfil aprobado",
      text: suspended ? "Perfil suspendido: no puedes participar en campañas." : rejectedFinal ? "No hemos podido aprobar tu perfil." : creator.review_status === "pending" ? "Lo revisamos en menos de 24 h." : changesRequested ? creator.review_note || "Hay cambios pendientes." : "Ya puedes proponer tu precio en las campañas.",
      href: suspended || rejectedFinal ? "/app/creador/ayuda" : "/app/creador/cuenta",
    },
    { done: !!fiscal?.tax_id, label: "Datos para cobrar", text: fiscal?.tax_id ? "Listo para pedir cobros." : "Solo hacen falta cuando quieras cobrar.", href: "/app/creador/dinero" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;
  const pill = (cls: string, text: string) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{text}</span>;
  // «Te toca» (#332): cada pendiente con su enlace directo.
  const todoRow = (t: CreatorTodoItem) => {
    const late = !!t.deadline && new Date(t.deadline) < new Date();
    const row = {
      publish: { pill: pill(late ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn", late ? "Fuera de plazo" : "Publicar"), text: <>Publica tu vídeo aprobado de <strong>{t.campaignName}</strong> y pega el enlace{t.deadline ? <span className="text-xs text-subtle"> · {late ? "el plazo terminó el" : "antes del"} {formatDateTimeEs(t.deadline)}</span> : null}</>, href: "/app/creador/videos", cta: "Pegar enlace" },
      failed: { pill: pill("bg-danger/15 text-danger", "Enlace no válido"), text: <>Revisa la publicación de <strong>{t.campaignName}</strong> y pega el enlace de nuevo{t.deadline ? <span className="text-xs text-subtle"> · plazo {formatDateTimeEs(t.deadline)}</span> : null}</>, href: "/app/creador/videos", cta: "Corregir" },
      first: { pill: pill(late ? "bg-danger/15 text-danger" : "bg-warn/15 text-warn", late ? "Fuera de plazo" : "Tu vídeo"), text: <>Publica tu vídeo y pega el enlace en <strong>{t.campaignName}</strong>{t.deadline ? <span className="text-xs text-subtle"> · {late ? "el plazo terminó el" : "antes del"} {formatDateTimeEs(t.deadline)}</span> : null}</>, href: `/app/creador/campanas/${t.campaignId}`, cta: "Enviar vídeo" },
      counter: { pill: pill("bg-brand/15 text-brand", "Contraoferta"), text: <>Te ofrecen {formatMoney(t.cents)} por vídeo en <strong>{t.campaignName}</strong>{t.since ? <span className="text-xs text-subtle"> · {ageEs(t.since)}</span> : null}</>, href: `/app/creador/campanas/${t.campaignId}`, cta: "Responder" },
      event: { pill: pill("bg-ok/15 text-ok", "Evento"), text: <>Te han aceptado en <strong>{t.campaignName}</strong>{t.deadline ? <span className="text-xs text-subtle"> · {formatDateTimeEs(t.deadline)}</span> : null}</>, href: `/app/creador/eventos/${t.campaignId}`, cta: "Ver evento" },
      changes: { pill: pill("bg-foreground/[0.07] text-foreground/80", "Cambios pedidos"), text: <>Te piden cambios en tu vídeo de <strong>{t.campaignName}</strong>{t.since ? <span className="text-xs text-subtle"> · {ageEs(t.since)}</span> : null}</>, href: `/app/creador/campanas/${t.campaignId}`, cta: "Subir nueva versión" },
    }[t.kind];
    return (
      <li key={`${t.kind}:${t.id}`} className="flex flex-wrap items-center gap-3 py-3 text-sm">
        {row.pill}
        {/* Ancho mínimo: en el móvil el botón baja de línea en vez de dejar el texto a una palabra por línea (#426). */}
        <span className="min-w-[12rem] flex-1">{row.text}</span>
        <Link href={row.href} className="btn-secondary text-xs">{row.cta}</Link>
      </li>
    );
  };

  return (
    <>
      <Banner icon="home" title={name.trim() ? `Hola, ${name.trim().split(" ")[0]}` : "Hola"} highlight="👋" subtitle="Tu panel de creador. Aquí ves tu estado, tus campañas y lo que has ganado." action={<StatusPill status={rejectedFinal ? "rejected_final" : creator.review_status} />} />

      {suspended && (
        <div className="mb-6">
          <Notice tone="danger" title="Tu perfil está suspendido" action={<Link href="/app/creador/ayuda" className="btn-secondary text-xs">Escribir al equipo</Link>}>
            {creator.review_note ? `${creator.review_note} ` : ""}Mientras tanto no puedes proponer precios, aceptar contraofertas ni subir vídeos. Puedes pedir el cobro del saldo que ya tienes.
          </Notice>
        </div>
      )}
      {creator.review_status === "pending" && (
        <div className="mb-6">
          <Notice tone="warn" title="Tu perfil está en revisión">Comprobamos que tu cuenta es real y que sales en tus vídeos. Te avisamos en menos de 24 h.</Notice>
        </div>
      )}
      {recent.length > 0 && (
        <div className="mb-6">
          <Notice tone={recent.length >= 3 ? "danger" : "warn"} title={`Tienes ${recent.length} aviso${recent.length > 1 ? "s" : ""} en los últimos 90 días (con 3 revisamos tu cuenta)`} action={<Link href="/app/creador/cuenta#avisos" className="btn-secondary text-xs">Ver avisos</Link>}>
            Último: {recent[0].reason}
          </Notice>
        </div>
      )}
      {changesRequested && (
        <div className="mb-6">
          <Notice tone="danger" title="Necesitamos cambios en tu perfil" action={<Link href="/app/creador/cuenta" className="btn-primary text-xs">Revisar mi cuenta</Link>}>{creator.review_note || "Revisa tu cuenta y vuelve a enviarla."}</Notice>
        </div>
      )}
      {rejectedFinal && (
        <div className="mb-6">
          <Notice tone="danger" title="No hemos podido aprobar tu perfil" action={<Link href="/app/creador/ayuda" className="btn-secondary text-xs">Escribir al equipo</Link>}>
            {creator.review_note ? `Motivo: ${creator.review_note} ` : ""}Por ahora no encaja con lo que buscan las campañas, así que no puedes participar en ellas. Si tu cuenta crece o cambias de tipo de contenido, escríbenos y lo volvemos a mirar. Puedes pedir el cobro del saldo que ya tengas.
          </Notice>
        </div>
      )}

      {/* Creadores dados de alta antes de pedir ciudad, edad y género (13/11/2026): aviso que se puede cerrar. */}
      {missingDemographics(creator) && !s.viewingAs && <DemographicsNotice />}
      {todo.length > 0 && (
        <Panel className="mb-6">
          <SectionTitle icon="bell" aside={`${todo.length} pendiente${todo.length > 1 ? "s" : ""}`}>Te toca</SectionTitle>
          <ul className="divide-y divide-border">{todo.map(todoRow)}</ul>
        </Panel>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          icon="money"
          label="Puedes pedir por vídeo (baile)"
          value={ranges ? rangeText(ranges.dance_trend.minCents, ranges.dance_trend.maxCents) : "—"}
          hint={ranges ? `Lip sync ${rangeText(ranges.lipsync.minCents, ranges.lipsync.maxCents)} · Fotos ${rangeText(ranges.photo_trend.minCents, ranges.photo_trend.maxCents)}` : "Según tus views: conecta tu TikTok."}
          tone="brand"
        />
        <Tile icon="stats" label="Views medias (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `${platformLabel(main.platform)} · @${main.handle}` : "Conecta tu TikTok"} />
        <Tile icon="campaigns" label="Vídeos aprobados" value={totals.videos} hint={`${formatMoney(totals.cents)} ganados · ${totals.paid} vídeo${totals.paid === 1 ? "" : "s"} abonado${totals.paid === 1 ? "" : "s"} a tu saldo`} />
        <Tile icon="money" label="Saldo disponible" value={formatMoney(money.available_cents)} hint={money.available_cents ? "Ya con la comisión descontada: cuándo y cómo cobrarlo, en Mi dinero" : money.pending_cents ? `${formatMoney(money.pending_cents)} pendientes` : "Lo que puedes cobrar ya"} tone="ok" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="check" aside={`${doneCount}/${checklist.length} completados`}>Para empezar a ganar dinero</SectionTitle>
          <ul className="divide-y divide-border">
            {checklist.map((c) => (
              <li key={c.label}>
                <Link href={c.href} className="group flex items-center gap-3 py-3">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${c.done ? "bg-ok text-white" : "border border-foreground/20 text-dim"}`}>
                    <Icon name={c.done ? "check" : "arrow"} size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${c.done ? "text-foreground/80 line-through decoration-white/40" : ""}`}>{c.label}<span className="sr-only">{c.done ? " (hecho)" : " (pendiente)"}</span></span>
                    <span className="block truncate text-xs text-subtle">{c.text}</span>
                  </span>
                  {!c.done && <Icon name="chevron" size={16} className="-rotate-90 text-dim group-hover:text-foreground" />}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-3">
          <LinkRow href="/app/creador/campanas" icon="campaigns" title="Campañas" text="Las campañas abiertas ahora mismo: propón tu precio." />
          <LinkRow href="/app/creador/dinero" icon="money" title="Mi dinero" text="Saldo, cobros y facturas." />
          <LinkRow href="/app/creador/referidos" icon="referrals" title="Invita a otros creadores" text="Gana un % de lo que cobren." />
          {panel.community_url && (
            <a href={panel.community_url} target="_blank" rel="noreferrer noopener" className="group flex items-center gap-3 rounded-xl border border-brand/40 bg-brand/10 px-4 py-3 transition hover:bg-brand/15">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand text-on-brand"><Icon name="whatsapp" size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{panel.community_label}</span>
                <span className="block text-xs text-subtle">Avisos de campañas nuevas y dudas rápidas.</span>
              </span>
              <Icon name="external" size={16} className="text-dim" />
            </a>
          )}
        </div>
      </div>
    </>
  );
}
