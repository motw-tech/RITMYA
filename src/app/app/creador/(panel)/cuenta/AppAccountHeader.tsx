import Link from "next/link";
import { Icon } from "@/components/app/icons";
import { formatNumber } from "@/lib/pricing";
import { tierRangesFor } from "@/lib/cpm-tiers";
import { FORMAT_INFO, type Format } from "@/lib/campaign-formats";
import { platformLabel } from "@/lib/platforms";
import { formatMoney } from "@/lib/pricing";
import { RefreshAccount } from "./RefreshAccount";

/** «700 K», «1,2 M»; por debajo de mil, el número tal cual. */
function compact(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M`;
  if (n >= 10_000) return `${Math.round(n / 1000).toLocaleString("es-ES")} K`;
  return formatNumber(n);
}

/** «28–98 €» (o un solo importe si coinciden). */
const span = (min: number, max: number) => (min >= max ? formatMoney(max) : `${formatMoney(min).replace(/\s?€$/, "")}–${formatMoney(max)}`);

const ORDER: Format[] = ["lipsync", "dance_trend", "photo_trend"];

/**
 * Cabecera de Cuenta en la app (diseño del 19/11/2026): foto o iniciales, nombre y cuenta principal; seguidores y
 * views medias con «Actualizar» (vuelve a medir la cuenta); lo que puede pedir por vídeo en cada formato según su tramo
 * de views (src/lib/cpm-tiers.ts); y la tarjeta para invitar amigos.
 */
export function AppAccountHeader({ name, avatar, account, referralPct }: { name: string; avatar: string | null; account: { platform: string; handle: string; followers: number | null; median_views_30d: number | null; link_status: string | null } | null; referralPct: string }) {
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "R";
  const ranges = account?.link_status === "linked" ? tierRangesFor(account.median_views_30d) : null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        {avatar ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatar} alt="" className="h-16 w-16 shrink-0 rounded-full object-cover" />
        ) : (
          <span className="vz-app-dark flex h-16 w-16 shrink-0 items-center justify-center !rounded-full text-xl font-extrabold" aria-hidden="true">{initials}</span>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[26px] font-extrabold leading-tight tracking-tight">{name}</h1>
          {account ? <p className="truncate text-[15px] text-muted">@{account.handle} · {platformLabel(account.platform)}</p> : <p className="text-[15px] text-muted">Sin cuenta conectada</p>}
        </div>
      </div>

      {account ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="vz-app-card px-4 py-3">
              <p className="text-sm text-muted">Seguidores</p>
              <p className="text-2xl font-extrabold tabular-nums tracking-tight">{compact(account.followers)}</p>
            </div>
            <div className="vz-app-card px-4 py-3">
              <p className="text-sm text-muted">Media views</p>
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
                <span>{FORMAT_INFO[f].label}</span>
                <span className="font-extrabold tabular-nums">{span(ranges[f].minCents, ranges[f].maxCents)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="vz-app-card px-4 py-4 text-[15px] text-muted">Sale de tus views: conecta y mide tu cuenta para verlo.</p>
        )}
      </div>

      <Link href="/app/creador/referidos" className="vz-app-dark flex items-center gap-4 px-4 py-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-[#13213c]"><Icon name="gift" size={22} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-extrabold leading-snug">Invita a tus amigos y gana dinero</span>
          <span className="block text-sm text-white/75">Hasta un {referralPct} de lo que cobren</span>
        </span>
        <Icon name="chevron" size={18} className="-rotate-90 text-white/80" />
      </Link>
    </div>
  );
}
