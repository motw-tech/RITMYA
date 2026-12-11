import Link from "next/link";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { FormatIcon } from "@/components/app/FormatIcon";
import { Icon } from "@/components/app/icons";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { formatMoney } from "@/lib/pricing";
import { PageTitle } from "@/components/app/creator/ui";

export interface AppCampaignCard {
  id: string;
  name: string;
  artist: string | null;
  formats: Format[];
  cover: string | null;
  video: string | null;
  /** % completado de la campaña (sin euros, como en la web); null sin bolsa. */
  pct: number | null;
  /** Días que le quedan (null sin fecha de fin). */
  daysLeft: number | null;
  /** 1.er premio de su bolsa de premios, en céntimos (null sin bolsa de premios). */
  firstPrizeCents: number | null;
}

/** Algo que hacer ya: poco tiempo para publicar o un vídeo rechazado (especificación, Campañas → Pendientes). */
export interface AppPendingItem {
  id: string;
  campaign: string;
  kind: "time" | "rejected";
  /** Horas que le quedan para publicar («time»). */
  hours: number | null;
}

/** Campaña pausada, terminada o en la que esta vez no entró (solo en la web). */
export interface AppPastCard {
  id: string;
  name: string;
  artist: string | null;
  cover: string | null;
  video: string | null;
  /** Estado de su propuesta («Esta vez no», «Aceptado»…), si tiene. */
  status: string | null;
  /** Estado de la campaña («Pausada», «Terminada», «Cancelada»…), si no está en marcha. */
  state: string | null;
  /** «Cobras X € por vídeo» si tiene precio cerrado. */
  price: string | null;
}

/** Tarjeta compacta de una campaña anterior: miniatura, nombre, artista, estado y precio cerrado. */
function PastCard({ c }: { c: AppPastCard }) {
  const sub = [c.artist, c.status && c.state ? c.state : null, c.price].filter(Boolean).join(" · ");
  const tag = c.status ?? c.state;
  return (
    <Link href={`/app/creador/campanas/${c.id}`} className="vz-app-card flex items-center gap-3 p-3 transition hover:border-foreground/25">
      <AppCover image={c.cover} video={c.video} className="aspect-square w-14 shrink-0 !rounded-xl" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-bold">{c.name}</span>
        {sub && <span className="block truncate text-[13px] text-muted">{sub}</span>}
      </span>
      {tag && <span className="vz-app-tag shrink-0">{tag}</span>}
    </Link>
  );
}

/** Orden de los filtros de la especificación: Todas, Baile, Lip sync, Fotos. */
const FILTERS: Format[] = ["dance_trend", "lipsync", "photo_trend"];

/** Portada cuadrada; sin imagen ni vídeo, el hueco de la portada del diseño. */
export function AppCover({ image, video, className = "" }: { image: string | null; video: string | null; className?: string }) {
  if (!image && !video)
    return (
      <div className={`vz-app-cover rounded-2xl ${className}`} aria-hidden="true">
        <Icon name="image" size={30} />
      </div>
    );
  return <CampaignCover image={image} video={video} rounded="rounded-2xl" className={className} lazy sizes="160px" />;
}

/** «Quedan 19 días» / «Último día». */
export const daysLeftText = (d: number) => (d <= 0 ? "Último día" : `Quedan ${d} ${d === 1 ? "día" : "días"}`);

/** Etiqueta azul con el trofeo: «Hasta X € extra» (el 1.er premio de la bolsa). */
export function ExtraTag({ cents, className = "" }: { cents: number; className?: string }) {
  return (
    <span className={`vz-app-tag vz-app-tag-navy inline-flex items-center gap-1 whitespace-nowrap ${className}`}>
      <Icon name="trophy" size={13} /> Hasta {formatMoney(cents)} extra
    </span>
  );
}

/** Tarjeta de una campaña abierta: en el móvil, portada cuadrada a la izquierda; en la web, portada arriba (rejilla de 3). */
function Card({ c }: { c: AppCampaignCard }) {
  return (
    <Link href={`/app/creador/campanas/${c.id}`} className="vz-app-card flex flex-col p-3 transition active:scale-[0.99] md:overflow-hidden md:p-0 md:hover:border-foreground/25">
      <div className="flex gap-4 md:flex-col md:gap-0">
        <div className="relative w-[38%] max-w-36 shrink-0 md:w-full md:max-w-none">
          <AppCover image={c.cover} video={c.video} className="aspect-square w-full md:aspect-[16/10] md:!rounded-none" />
          {c.firstPrizeCents ? <ExtraTag cents={c.firstPrizeCents} className="absolute right-3 top-3 !hidden md:!inline-flex" /> : null}
        </div>
        <div className="flex min-w-0 flex-1 flex-col py-0.5 md:px-4 md:pt-3.5">
          {c.firstPrizeCents ? <ExtraTag cents={c.firstPrizeCents} className="mb-1.5 self-start md:!hidden" /> : null}
          <p className="line-clamp-2 break-words text-lg font-extrabold leading-tight tracking-tight md:text-[17px]">{c.name}</p>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted md:text-[13px]">
            {c.artist && <span className="truncate">{c.artist}</span>}
            {c.artist && c.formats.length > 0 && <span aria-hidden="true">·</span>}
            {c.formats.map((f) => <FormatIcon key={f} format={f} size={14} className="shrink-0" />)}
            <span className="truncate">{c.formats.map((f) => FORMAT_INFO[f].label).join(" o ")}</span>
          </p>
          {c.pct != null && (
            <div className="vz-app-track mt-2.5" role="img" aria-label={`Campaña completada al ${c.pct} %`}>
              <span style={{ width: `${Math.max(2, c.pct)}%` }} />
            </div>
          )}
          <p className="mt-1.5 text-[13px] text-muted md:flex md:justify-between md:gap-2 md:text-xs">
            {c.pct != null && <span className="md:font-semibold md:text-foreground">{c.pct} % completada</span>}
            {c.pct != null && c.daysLeft != null && <span className="md:hidden" aria-hidden="true"> · </span>}
            {c.daysLeft != null && <span className="md:ml-auto">{daysLeftText(c.daysLeft)}</span>}
          </p>
        </div>
      </div>
      <span className="vz-app-btn mt-3 w-full md:mx-4 md:mb-4 md:mt-3 md:w-auto md:!min-h-10 md:!text-[15px]">Participar</span>
    </Link>
  );
}

/**
 * Campañas (especificación de RITMYA, fase 2; también en la web desde el 26/11/2026): «Pendientes» arriba solo si
 * queda poco tiempo para publicar o le han rechazado un vídeo; «Abiertas» con filtros por formato (con su icono) y una
 * tarjeta por campaña con «Hasta X € extra» y «Participar». Sin precio en la tarjeta, sin las campañas en las que no
 * entró ni las cerradas: lo suyo está en Mis campañas.
 */
export function AppCampaigns({ filter, open, pending, notice, emptyText, past = [] }: { filter: Format | null; open: AppCampaignCard[]; pending: AppPendingItem[]; notice?: React.ReactNode; emptyText: string; past?: AppPastCard[] }) {
  return (
    <>
      <PageTitle title="Campañas" subtitle="Canciones que buscan creadores como tú." />
      {notice && <div className="mb-4">{notice}</div>}
      {pending.length > 0 && (
        <section className="mb-6 md:mb-8" aria-labelledby="pendientes">
          <h2 id="pendientes" className="vz-app-h2 mb-3 flex items-center gap-2"><span className="hidden h-1.5 w-1.5 rounded-full bg-brand md:inline-block" aria-hidden="true" />Pendientes</h2>
          <ul className="vz-app-list md:grid md:grid-cols-2 md:gap-3.5 md:overflow-visible md:rounded-none md:border-0 md:bg-transparent">
            {pending.map((p) => (
              <li key={p.id} className={`md:rounded-[var(--radius-card)] md:border md:border-border ${p.kind === "time" ? "md:border-navy md:bg-navy md:text-cream" : "md:bg-surface"}`}>
                <Link href="/app/creador/mis-campanas?apartado=pendientes" className={`vz-app-row ${p.kind === "time" ? "md:text-cream" : ""}`}>
                  {p.kind === "time" ? <Icon name="clock" size={20} className="shrink-0" /> : <Icon name="alert" size={20} className="shrink-0 text-danger" />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{p.campaign}</span>
                    {p.kind === "time" ? (
                      <span className="block text-sm font-medium opacity-80">{p.hours != null && p.hours > 0 ? `Quedan ${p.hours} h para publicarlo` : "Se acaba tu plazo para publicarlo"}</span>
                    ) : (
                      <span className="block text-sm font-semibold text-danger">Han rechazado tu vídeo<span className="md:hidden"> · Revisar</span></span>
                    )}
                  </span>
                  <span className="vz-app-btn vz-app-btn-sm hidden !min-h-9 px-4 text-sm md:inline-flex" aria-hidden="true">{p.kind === "time" ? "Publicar" : "Revisar"}</span>
                  <Icon name="chevron" size={16} className="-rotate-90 text-muted md:hidden" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="abiertas">
        <div className="md:mb-4 md:flex md:items-center md:justify-between md:gap-4">
          <h2 id="abiertas" className="vz-app-h2 mb-3 md:mb-0">Abiertas</h2>
          <nav aria-label="Filtrar por formato" className="-mx-[var(--vz-px,1rem)] mb-4 flex gap-2 overflow-x-auto px-[var(--vz-px,1rem)] pb-1 [scrollbar-width:none] md:mx-0 md:mb-0 md:px-0 md:pb-0">
            <Link href="/app/creador/campanas" replace scroll={false} aria-current={!filter ? "page" : undefined} className="vz-app-chip md:!h-9 md:!text-[13px]">Todas</Link>
            {FILTERS.map((f) => (
              <Link key={f} href={`/app/creador/campanas?tipo=${f}`} replace scroll={false} aria-current={filter === f ? "page" : undefined} className="vz-app-chip md:!h-9 md:!text-[13px]">
                <FormatIcon format={f} size={16} /> {FORMAT_INFO[f].label}
              </Link>
            ))}
          </nav>
        </div>
        {open.length ? (
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3.5 md:space-y-0 xl:grid-cols-3">{open.map((c) => <Card key={c.id} c={c} />)}</div>
        ) : (
          <div className="vz-app-card px-5 py-8 text-center">
            <Icon name="music" size={28} className="mx-auto text-muted" />
            <p className="mt-2 text-[15px] text-muted">{emptyText}</p>
          </div>
        )}
      </section>
      {past.length > 0 && (
        <section className="vz-web-only mt-8" aria-labelledby="anteriores">
          <h2 id="anteriores" className="vz-app-h2 mb-3">Pausadas, terminadas o en las que esta vez no has entrado</h2>
          <div className="space-y-3 md:grid md:grid-cols-2 md:gap-3.5 md:space-y-0 xl:grid-cols-3">{past.map((c) => <PastCard key={c.id} c={c} />)}</div>
        </section>
      )}
    </>
  );
}
