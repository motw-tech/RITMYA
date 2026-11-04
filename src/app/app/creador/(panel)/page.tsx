import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon } from "@/components/app/icons";
import { Banner, LinkRow, Notice, Panel, SectionTitle, StatusPill, Tile } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { getMyEarnings } from "@/lib/money";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { createClient } from "@/lib/supabase/server";

export default async function CreatorHome() {
  const s = await requireRole("creator");
  const [bundle, panel] = await Promise.all([getMyCreator(s.userId), getPanelContent()]);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  const main = primaryAccount(accounts);
  const money = await getMyEarnings(s.userId);
  const supabase = await createClient();
  const [{ count: statsCount }, { data: strikes }] = await Promise.all([
    supabase.from("stats_uploads").select("id", { count: "exact", head: true }).eq("creator_id", s.userId),
    supabase.from("creator_strikes").select("*").eq("creator_id", s.userId).order("created_at", { ascending: false }),
  ]);
  const tiktok = accounts.find((a) => a.platform === "tiktok");
  const fiscal = (creator.fiscal ?? null) as { tax_id?: string } | null;
  const name = creator.display_name || s.profile.full_name || "";

  const checklist = [
    { done: creator.review_status === "approved", label: "Perfil aprobado", text: creator.review_status === "pending" ? "Lo revisamos en menos de 24 h." : creator.review_status === "rejected" ? creator.review_note || "Hay cambios pendientes." : "Ya puedes recibir campañas.", href: "/app/creador/cuenta" },
    { done: tiktok?.link_status === "linked", label: "TikTok vinculado", text: tiktok ? (tiktok.link_status === "linked" ? `@${tiktok.handle}` : "Pon el código en tu bio y verifica.") : "Vincula tu cuenta de TikTok.", href: "/app/creador/cuentas-vinculadas" },
    { done: (statsCount ?? 0) > 0, label: "Estadísticas subidas", text: (statsCount ?? 0) > 0 ? "Gracias. Las revisamos para ajustar tu precio." : "Sube un vídeo de tus últimos 30 días.", href: "/app/creador/estadisticas" },
    { done: !!fiscal?.tax_id, label: "Datos para cobrar", text: fiscal?.tax_id ? "Listo para pedir cobros." : "Necesarios para pagarte.", href: "/app/creador/dinero" },
  ];
  const doneCount = checklist.filter((c) => c.done).length;

  return (
    <>
      <Banner icon="home" title={`Hola, ${name.split(" ")[0]}`} highlight="👋" subtitle="Tu panel de creador. Aquí ves tu estado, tus campañas y lo que has ganado." action={<StatusPill status={creator.review_status} />} />

      {creator.review_status === "pending" && (
        <div className="mb-6">
          <Notice tone="warn" title="Tu perfil está en revisión">Comprobamos que tu cuenta es real y que sales en tus vídeos. Mientras tanto, completa los pasos de abajo para ir más rápido.</Notice>
        </div>
      )}
      {(strikes?.length ?? 0) > 0 && (
        <div className="mb-6">
          <Notice tone={strikes!.length >= 3 ? "danger" : "warn"} title={`Tienes ${strikes!.length} aviso${strikes!.length > 1 ? "s" : ""} (con 3 revisamos tu cuenta)`} action={<Link href="/app/creador/cuenta#avisos" className="btn-secondary text-xs">Ver avisos</Link>}>
            Último: {strikes![0].reason}
          </Notice>
        </div>
      )}
      {creator.review_status === "rejected" && (
        <div className="mb-6">
          <Notice tone="danger" title="Necesitamos cambios en tu perfil" action={<Link href="/app/creador/cuenta" className="btn-primary text-xs">Revisar mi cuenta</Link>}>{creator.review_note || "Revisa tu cuenta y vuelve a enviarla."}</Notice>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile icon="money" label="Precio por vídeo" value={formatEur(creator.price_cents)} hint={creator.suggested_price_cents ? `Sugerido ${formatEur(creator.suggested_price_cents)}` : "Sin cifras verificadas"} tone="brand" />
        <Tile icon="stats" label="Views medias (30 días)" value={formatNumber(main?.median_views_30d)} hint={main ? `${main.platform} · @${main.handle}` : "Vincula una cuenta"} />
        <Tile icon="campaigns" label="Vídeos aprobados" value={money.earnings.filter((e) => e.kind === "video" && e.status !== "cancelled").length} hint="En todas tus campañas" />
        <Tile icon="money" label="Saldo disponible" value={formatMoney(money.summary.available_cents)} hint={money.summary.available_cents ? "Bruto: al cobrar se descuenta la gestión (lo ves en Mi dinero)" : money.summary.pending_cents ? `${formatMoney(money.summary.pending_cents)} pendientes` : "Lo que puedes cobrar ya"} tone="ok" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="check" aside={`${doneCount}/${checklist.length} completados`}>Para empezar a ganar</SectionTitle>
          <ul className="divide-y divide-white/10">
            {checklist.map((c) => (
              <li key={c.label}>
                <Link href={c.href} className="group flex items-center gap-3 py-3">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${c.done ? "bg-ok text-white" : "border border-white/20 text-white/40"}`}>
                    <Icon name={c.done ? "check" : "arrow"} size={14} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${c.done ? "text-white/60 line-through decoration-white/30" : ""}`}>{c.label}</span>
                    <span className="block truncate text-xs text-white/50">{c.text}</span>
                  </span>
                  {!c.done && <Icon name="chevron" size={16} className="-rotate-90 text-white/30 group-hover:text-white" />}
                </Link>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="space-y-3">
          <LinkRow href="/app/creador/campanas" icon="campaigns" title="Campañas" text="Las campañas abiertas que encajan contigo." />
          <LinkRow href="/app/creador/dinero" icon="money" title="Mi dinero" text="Saldo, cobros y facturas." />
          <LinkRow href="/app/creador/referidos" icon="referrals" title="Invita a otros creadores" text={`Gana un % de sus campañas. Para siempre.`} />
          {panel.community_url && (
            <a href={panel.community_url} target="_blank" rel="noreferrer" className="group flex items-center gap-3 rounded-xl border border-brand/40 bg-brand/10 px-4 py-3 transition hover:bg-brand/15">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand text-white"><Icon name="whatsapp" size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{panel.community_label}</span>
                <span className="block text-xs text-white/60">Avisos de campañas nuevas y dudas rápidas.</span>
              </span>
              <Icon name="external" size={16} className="text-white/50" />
            </a>
          )}
        </div>
      </div>
    </>
  );
}
