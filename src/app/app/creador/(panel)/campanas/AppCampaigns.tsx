import Link from "next/link";
import { CampaignCover } from "@/components/app/creator/CampaignCover";
import { Icon } from "@/components/app/icons";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";

export interface AppCampaignCard {
  id: string;
  name: string;
  artist: string | null;
  formats: Format[];
  cover: string | null;
  video: string | null;
  /** % completado de la campaña (sin euros, como en la web); null sin bolsa. */
  pct: number | null;
  /** Precio que se enseña: el acordado, el propuesto, la contraoferta o el recomendado según sus views. */
  price: string | null;
  /** Estado de su propuesta («Enviada», «Contraoferta»…) o de la campaña; sin estado, botón «Proponer». */
  status: { label: string; tone: "brand" | "ok" | "warn" | "muted" } | null;
}

/** Orden de los filtros del diseño del 19/11/2026. */
const FILTERS: Format[] = ["lipsync", "dance_trend", "photo_trend"];

const tone = { brand: "bg-brand/15 text-brand-ink", ok: "bg-ok/15 text-ok", warn: "bg-warn/15 text-warn", muted: "bg-foreground/[0.07] text-foreground/80" } as const;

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

function Card({ c }: { c: AppCampaignCard }) {
  return (
    <Link href={`/app/creador/campanas/${c.id}`} className="vz-app-card flex gap-4 p-3 transition active:scale-[0.99]">
      <AppCover image={c.cover} video={c.video} className="aspect-square w-[42%] max-w-40 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col py-1">
        <p className="line-clamp-2 break-words text-xl font-extrabold leading-tight tracking-tight">{c.name}</p>
        <p className="truncate text-[15px] text-muted">{[c.artist, c.formats.map((f) => FORMAT_INFO[f].label).join(", ")].filter(Boolean).join(" · ")}</p>
        {c.pct != null && (
          <>
            <div className="vz-app-track mt-2.5" role="img" aria-label={`Campaña completada al ${c.pct} %`}>
              <span style={{ width: `${Math.max(2, c.pct)}%` }} />
            </div>
            <p className="mt-1.5 text-sm text-muted" aria-hidden="true">{c.pct} % completada</p>
          </>
        )}
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          <span className="text-2xl font-extrabold tabular-nums tracking-tight">{c.price ?? ""}</span>
          {c.status ? <span className={`rounded-full px-3 py-1.5 text-xs font-bold ${tone[c.status.tone]}`}>{c.status.label}</span> : <span className="vz-app-btn vz-app-btn-sm">Proponer</span>}
        </div>
      </div>
    </Link>
  );
}

/** Campañas en la app (diseño del 19/11/2026): título, filtros por formato y tarjetas con portada, % y precio. */
/**
 * `out`: campañas que siguen en marcha en las que esta vez no ha entrado (propuesta rechazada, de baja…); `ended`: las
 * pausadas o terminadas en las que participó. Por separado (20/11/2026): con un solo «Anteriores» parecía que una
 * campaña en marcha ya había terminado.
 */
export function AppCampaigns({ filter, mine, open, out, ended, notice, emptyText }: { filter: Format | null; mine: AppCampaignCard[]; open: AppCampaignCard[]; out: AppCampaignCard[]; ended: AppCampaignCard[]; notice?: React.ReactNode; emptyText: string }) {
  const past = [...out, ...ended];
  return (
    <>
      <h1 className="vz-app-h1 mb-4">Campañas</h1>
      <nav aria-label="Filtrar por formato" className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        <Link href="/app/creador/campanas" scroll={false} aria-current={!filter ? "page" : undefined} className="vz-app-chip">Todas</Link>
        {FILTERS.map((f) => (
          <Link key={f} href={`/app/creador/campanas?tipo=${f}`} scroll={false} aria-current={filter === f ? "page" : undefined} className="vz-app-chip">{FORMAT_INFO[f].label}</Link>
        ))}
      </nav>
      {notice && <div className="mb-4">{notice}</div>}
      {mine.length > 0 && (
        <section className="mb-6" aria-labelledby="tus-campanas">
          <h2 id="tus-campanas" className="vz-app-h2 mb-3">Tus campañas</h2>
          <div className="space-y-3">{mine.map((c) => <Card key={c.id} c={c} />)}</div>
        </section>
      )}
      <section aria-labelledby="abiertas">
        <h2 id="abiertas" className={mine.length || past.length ? "vz-app-h2 mb-3" : "sr-only"}>Abiertas</h2>
        {open.length ? (
          <div className="space-y-3">{open.map((c) => <Card key={c.id} c={c} />)}</div>
        ) : (
          <div className="vz-app-card px-5 py-8 text-center">
            <Icon name="music" size={28} className="mx-auto text-muted" />
            <p className="mt-2 text-[15px] text-muted">{emptyText}</p>
          </div>
        )}
      </section>
      {out.length > 0 && (
        <section className="mt-6" aria-labelledby="sin-entrar">
          <h2 id="sin-entrar" className="vz-app-h2 mb-3">En las que esta vez no has entrado</h2>
          <div className="space-y-3">{out.map((c) => <Card key={c.id} c={c} />)}</div>
        </section>
      )}
      {ended.length > 0 && (
        <section className="mt-6" aria-labelledby="terminadas">
          <h2 id="terminadas" className="vz-app-h2 mb-3">Pausadas o terminadas</h2>
          <div className="space-y-3">{ended.map((c) => <Card key={c.id} c={c} />)}</div>
        </section>
      )}
    </>
  );
}
