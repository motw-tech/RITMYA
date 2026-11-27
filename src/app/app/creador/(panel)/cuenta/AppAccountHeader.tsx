import Link from "next/link";
import { formatNumber } from "@/lib/pricing";
import { tierRangesFor } from "@/lib/cpm-tiers";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { platformLabel } from "@/lib/platforms";
import { formatMoney } from "@/lib/pricing";
import { RefreshAccount } from "./RefreshAccount";
import { FormatIcon } from "@/components/app/FormatIcon";

/** «700 K», «1,2 M»; por debajo de mil, el número tal cual. */
function compact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M`;
  if (n >= 10_000) return `${Math.round(n / 1000).toLocaleString("es-ES")} K`;
  return formatNumber(n);
}

/** «28–98 €» (o un solo importe si coinciden). */
const span = (min: number, max: number) => (min >= max ? formatMoney(max) : `${formatMoney(min).replace(/\s?€$/, "")}–${formatMoney(max)}`);

const ORDER: Format[] = ["dance_trend", "lipsync", "photo_trend"];

/**
 * Cabecera de Cuenta en la app (diseño del 19/11/2026): foto o iniciales, nombre y cuenta principal; seguidores y
 * views medias con «Actualizar» (vuelve a medir la cuenta); lo que puede pedir por vídeo en cada formato según su tramo
 * de views (src/lib/cpm-tiers.ts), con «¿No estás de acuerdo? Habla con nosotros» (especificación, Cuenta).
 *
 * Con `web` (tarjeta «TikTok y precios» de Cuenta en la web): sin la fila de foto y nombre (va en la tarjeta Perfil),
 * con el título y «Actualizar» arriba, tres cajas (seguidores, views medias y avisos) y los rangos en tres columnas.
 */
export function AppAccountHeader({ name, avatar, account, status, titleTag: Title = "h1", web = false, strikes }: { web?: boolean; /** Avisos de los últimos 90 días (caja «Avisos y penalizaciones» de la web). */ strikes?: number; /** En la web la página ya tiene su h1 («Cuenta»). */ titleTag?: "h1" | "h2"; name: string; avatar: string | null; account: { platform: string; handle: string; followers: number | null; median_views_30d: number | null; link_status: string | null } | null; /** Etiqueta de su perfil («Aprobado», «En revisión»…). */ status?: { label: string; tone: "ok" | "review" | "danger" } }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "R";
  const ranges = account?.link_status === "linked" ? tierRangesFor(account.median_views_30d) : null;
  const talk = <a href="mailto:hola@ritmya.com?subject=Lo%20que%20cobro%20por%20v%C3%ADdeo" className="-mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-ink">¿No estás de acuerdo? Habla con nosotros</a>;
  if (web) {
    const box = "rounded-[14px] border border-border px-4 py-3";
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-extrabold">TikTok y precios</h2>
            {account && <p className="truncate text-[13px] text-muted">@{account.handle} · {platformLabel(account.platform)}</p>}
          </div>
          {account && <RefreshAccount platform={account.platform} handle={account.handle} compact />}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className={box}>
            <p className="text-xs text-muted">Seguidores</p>
            <p className="text-xl font-extrabold tabular-nums tracking-tight">{account ? compact(account.followers) : "—"}</p>
          </div>
          <div className={box}>
            <p className="text-xs text-muted">Views medias (30 días)</p>
            <p className="text-xl font-extrabold tabular-nums tracking-tight">{account?.median_views_30d != null ? formatNumber(account.median_views_30d) : "—"}</p>
          </div>
          {strikes != null && (
            <a href="#avisos" className={box}>
              <p className="text-xs text-muted">Avisos y penalizaciones</p>
              <p className="text-xl font-extrabold tabular-nums tracking-tight">{strikes}/3</p>
              <p className="text-[11px] text-muted">Con 3 en 90 días revisamos la cuenta</p>
            </a>
          )}
        </div>
        {!account && <Link href="/app/creador/cuentas-vinculadas" className="vz-app-btn w-full sm:w-auto">Conectar mi TikTok</Link>}
        <div>
          <p className="vz-app-kicker mb-2">Lo que cobras por vídeo</p>
          {ranges ? (
            <ul className="grid gap-3 sm:grid-cols-3">
              {ORDER.map((f) => (
                <li key={f} className="flex items-center gap-3 rounded-[14px] bg-[var(--segment)] px-4 py-3">
                  <FormatIcon format={f} size={20} />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold">{FORMAT_INFO[f].label}</span>
                    <span className="block font-extrabold tabular-nums">{span(ranges[f].minCents, ranges[f].maxCents)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">Sale de tus views: conecta y mide tu cuenta para verlo.</p>
          )}
        </div>
        {talk}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="vz-app-dark flex h-16 w-16 shrink-0 items-center justify-center !rounded-full text-xl font-extrabold" aria-hidden="true">{initials}</span>
        )}
        <div className="min-w-0 flex-1">
          <Title className="truncate text-[26px] font-extrabold leading-tight tracking-tight">{name}</Title>
          {account ? <p className="truncate text-[15px] text-muted">@{account.handle} · {platformLabel(account.platform)}</p> : <p className="text-[15px] text-muted">Sin cuenta conectada</p>}
        </div>
        {status && <span className={`vz-app-tag vz-app-tag-${status.tone} shrink-0 self-start`}>{status.label}</span>}
      </div>

      {account ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="vz-app-card px-4 py-3">
              <p className="text-sm text-muted">Seguidores</p>
              <p className="text-2xl font-extrabold tabular-nums tracking-tight">{compact(account.followers)}</p>
            </div>
            <div className="vz-app-card px-4 py-3">
              <p className="text-sm text-muted">Views medias</p>
              <p className="text-2xl font-extrabold tabular-nums tracking-tight">{account.median_views_30d != null ? formatNumber(account.median_views_30d) : "—"}</p>
            </div>
          </div>
          <RefreshAccount platform={account.platform} handle={account.handle} />
        </>
      ) : (
        <Link href="/app/creador/cuentas-vinculadas" className="vz-app-btn w-full">Conectar mi TikTok</Link>
      )}

      <div>
        <p className="vz-app-kicker mb-2">Lo que cobras por vídeo</p>
        {ranges ? (
          <ul className="vz-app-list">
            {ORDER.map((f) => (
              <li key={f} className="vz-app-row justify-between">
                <span className="inline-flex items-center gap-2"><FormatIcon format={f} size={18} /> {FORMAT_INFO[f].label}</span>
                <span className="font-extrabold tabular-nums">{span(ranges[f].minCents, ranges[f].maxCents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="vz-app-card px-4 py-4 text-[15px] text-muted">Sale de tus views: conecta y mide tu cuenta para verlo.</p>
        )}
      </div>

      {talk}
    </div>
  );
}
