import Link from "next/link";
import { PageTitle, StatusBadge, Empty } from "@/components/app/ui";
import { FilterPills, Pagination, pageRange, redirectPastEnd } from "@/components/app/Pagination";
import { requireRole } from "@/lib/auth";
import { formatDateEs } from "@/lib/dates";
import { hasPermission } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatEur, formatMoney, formatNumber } from "@/lib/pricing";
import { primaryAccount } from "@/lib/creators";
import { must } from "@/lib/must";
import { authEmails } from "@/lib/admin-data";
import { z } from "@/lib/validation";
import type { CreatorAccount } from "@/lib/database.types";
import { DeleteCreatorButton } from "./DeleteCreatorButton";
import { minimumStatusOf, type MinimumRow } from "@/lib/creator-minimum";
import { MINIMUM_SHORT } from "@/lib/creator/minimum";
import { reportError } from "@/lib/db";
import { ViewAsButton } from "@/components/app/ViewAsButton";
import { AGE_RANGES, GENDERS, ageFromBirthDate, genderLabel } from "@/lib/creator/demographics";
import { FORMATS, FORMAT_INFO, rangeText } from "@/lib/campaign-formats";
import { tierRangesFor } from "@/lib/cpm-tiers";

const FILTERS: [string, string][] = [
  ["all", "Todos"],
  ["pending", "Pendientes"],
  ["approved", "Aprobados"],
  ["rejected", "Rechazados"],
  ["incomplete", "Incompletos"],
  ["suspended", "Ocultos"],
  // Dados de baja con historial de pagos: se conservan por la contabilidad, pero fuera de las demás listas (10/11/2026).
  ["deleted", "De baja"],
];

const filters = z.object({
  // «Ver todos» de «Cuentas por verificar» en la bandeja: creadores con una vinculación pendiente (admin_pending_ids).
  pendiente: z.enum(["vinculaciones"]).optional().catch(undefined),
  estado: z.enum(["all", "pending", "approved", "rejected", "incomplete", "suspended", "deleted"]).catch("all"),
  q: z.string().trim().max(80).catch(""),
  // Ciudad (texto), rango de edad y género (reunión del 13/11/2026).
  ciudad: z.string().trim().max(80).catch(""),
  edad: z.enum(AGE_RANGES.map(([k]) => k) as [string, ...string[]]).optional().catch(undefined),
  genero: z.enum(GENDERS.map(([k]) => k) as [string, ...string[]]).optional().catch(undefined),
  pagina: z.string().optional(),
});

export default async function AdminCreators({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const s = await requireRole("admin");
  const canManage = hasPermission(s.profile, "platform.manage");
  const canDelete = hasPermission(s.profile, "creator.delete");
  const f = filters.parse({ q: "", ciudad: "", ...(await searchParams) });
  const age = AGE_RANGES.find(([k]) => k === f.edad);
  const { page, from, size } = pageRange(f.pagina);
  const admin = createAdminClient();
  // Búsqueda por nombre, email, usuario de redes o país, con el total para paginar (#184, #188).
  const search = (limit: number, offset: number) =>
    f.pendiente
      ? admin.rpc("admin_pending_ids", { p_kind: f.pendiente, p_limit: limit, p_offset: offset }).then((r) => ({ ...r, data: r.data?.map((x) => ({ user_id: x.id, total: x.total })) ?? null }))
      : admin.rpc("admin_creator_search", {
          p_q: f.q,
          p_status: f.estado,
          p_limit: limit,
          p_offset: offset,
          ...(f.ciudad ? { p_city: f.ciudad } : {}),
          ...(age ? { p_age_min: age[2], ...(age[3] != null ? { p_age_max: age[3] } : {}) } : {}),
          ...(f.genero ? { p_gender: f.genero } : {}),
        });
  const hits = must(await search(size, from), "búsqueda de creadores") ?? [];
  const ids = hits.map((h) => h.user_id);
  const total = Number(hits[0]?.total ?? 0);
  const extra = { ciudad: f.ciudad || undefined, edad: f.edad, genero: f.genero };
  const params = f.pendiente ? { pendiente: f.pendiente } : { estado: f.estado, q: f.q || undefined, ...extra };
  const filtered = !!(f.q || f.ciudad || f.edad || f.genero);
  // Página más allá de la última: sin filas no llega el total; se pide (una fila) y se va a la última página.
  if (!hits.length && page > 1) {
    const probe = must(await search(1, 0), "búsqueda de creadores") ?? [];
    redirectPastEnd({ data: [], error: null, count: Number(probe[0]?.total ?? 0) }, { page, size, base: "/app/admin/creadores", params });
  }
  const [creatorsRes, accountsRes, profilesRes, emails, minimums, macrosRes, belowRes] = await Promise.all([
    ids.length ? admin.from("creators").select("*").in("user_id", ids) : Promise.resolve({ data: [], error: null }),
    ids.length ? admin.from("creator_accounts").select("*").in("creator_id", ids) : Promise.resolve({ data: [] as CreatorAccount[], error: null }),
    ids.length ? admin.from("profiles").select("id, country, status").in("id", ids) : Promise.resolve({ data: [] as { id: string; country: string | null; status: string }[], error: null }),
    authEmails(ids),
    // Mínimo para entrar (TikTok): si no se puede leer, la columna lo dice en vez de dar a nadie por bueno.
    minimumStatusOf(ids).catch((e) => {
      reportError("admin creadores: mínimo", e);
      return null as Map<string, MinimumRow> | null;
    }),
    // Macroinfluencers (16/11/2026): siempre a mano arriba (son pocos), con su precio fijo.
    admin.from("creators").select("user_id, display_name, macro_price_cents, macro_fee_pct").eq("macro", true).order("display_name"),
    // AD5: quién se envió a revisión por debajo de los mínimos (lo decide el admin).
    ids.length ? admin.from("creator_private").select("user_id, below_minimum_at").in("user_id", ids).not("below_minimum_at", "is", null) : Promise.resolve({ data: [] as { user_id: string; below_minimum_at: string | null }[], error: null }),
  ]);
  const belowAt = new Map((must(belowRes, "mínimos") ?? []).map((r) => [r.user_id, r.below_minimum_at] as const));
  const macros = must(macrosRes, "macroinfluencers") ?? [];
  const byId = new Map((must(creatorsRes, "creadores") ?? []).map((c) => [c.user_id, c]));
  const creators = ids.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c);
  const accByCreator = new Map<string, CreatorAccount[]>();
  for (const a of must(accountsRes, "cuentas") ?? []) accByCreator.set(a.creator_id, [...(accByCreator.get(a.creator_id) ?? []), a]);
  const profById = new Map((must(profilesRes, "perfiles") ?? []).map((p) => [p.id, p]));

  return (
    <>
      <PageTitle title="Creadores" intro="Todos los registrados, estén donde estén del asistente. Entra en uno para editarlo, aprobarlo o borrarlo." actions={canManage ? <Link href="/app/admin/creadores/nuevo" className="btn-primary">+ Nuevo creador</Link> : undefined} />
      {macros.length > 0 && (
        <div className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <p className="text-xs font-medium text-muted">Macroinfluencers ({macros.length}) · precio fijo por vídeo</p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {macros.map((m) => (
              <li key={m.user_id}>
                <Link href={`/app/admin/creadores/${m.user_id}`} className="font-medium hover:underline">{m.display_name || "(sin nombre)"}</Link>{" "}
                <span className="text-muted">{m.macro_price_cents != null ? formatMoney(m.macro_price_cents) : "—"}{m.macro_fee_pct != null ? ` · comisión ${Number(m.macro_fee_pct)} %` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {f.pendiente && (
          <p className="w-full text-sm">
            Creadores con cuentas por verificar <Link href="/app/admin/creadores" className="badge bg-brand-soft text-brand">✕<span className="sr-only"> (quitar filtro)</span></Link>
          </p>
        )}
        {/* Con «?pendiente=» la lista no es la de ningún estado: ninguna píldora se marca como activa. */}
        <FilterPills base="/app/admin/creadores" params={{ estado: f.estado, q: f.q || undefined, ...extra }} name="estado" value={f.pendiente ? "" : f.estado} options={FILTERS} label="Estado del creador" />
        <form className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto" role="search">
          <input type="hidden" name="estado" value={f.estado} />
          <label className="sr-only" htmlFor="buscar-creador">Buscar creadores</label>
          <input id="buscar-creador" className="input sm:max-w-64" name="q" defaultValue={f.q} placeholder="Nombre, email, @usuario o país (ES)" />
          <label className="sr-only" htmlFor="buscar-ciudad">Ciudad</label>
          <input id="buscar-ciudad" className="input sm:max-w-40" name="ciudad" defaultValue={f.ciudad} placeholder="Ciudad" />
          <label className="sr-only" htmlFor="buscar-edad">Edad</label>
          <select id="buscar-edad" className="input sm:w-auto" name="edad" defaultValue={f.edad ?? ""}>
            <option value="">Cualquier edad</option>
            {AGE_RANGES.map(([k, l]) => (<option key={k} value={k}>{l} años</option>))}
          </select>
          <label className="sr-only" htmlFor="buscar-genero">Género</label>
          <select id="buscar-genero" className="input sm:w-auto" name="genero" defaultValue={f.genero ?? ""}>
            <option value="">Cualquier género</option>
            {GENDERS.map(([k, l]) => (<option key={k} value={k}>{l}</option>))}
          </select>
          <button className="btn-secondary">Buscar</button>
        </form>
      </div>

      {!creators.length ? (
        <Empty title={f.pendiente ? "No hay cuentas por verificar" : f.q ? `Nada coincide con «${f.q}»` : filtered ? "Ningún creador con esos filtros" : "No hay creadores en este estado"} />
      ) : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-border bg-surface">
          <table className="w-full text-sm">
            <thead className="bg-background text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-4 py-2">Creador</th>
                <th className="px-4 py-2">Cuenta principal</th>
                <th className="px-4 py-2 text-right">Media views</th>
                <th className="px-4 py-2" title="Lo que puede pedir en cualquier campaña según su mediana de views (tabla de tramos). Cada campaña lo acota con su máximo por vídeo y lo que le queda libre.">Rango por vídeo</th>
                <th className="px-4 py-2">Mínimo TikTok</th>
                <th className="px-4 py-2 text-right" title="Precio sugerido general del perfil: no es lo que puede pedir en una campaña (eso es el rango).">Sugerido</th>
                <th className="px-4 py-2 text-right">Precio</th>
                <th className="px-4 py-2">Audiencia</th>
                <th className="px-4 py-2">Estado</th>
                <th className="px-4 py-2"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {creators.map((c) => {
                const main = primaryAccount(accByCreator.get(c.user_id) ?? []);
                const p = profById.get(c.user_id);
                // Cuenta dada de baja (anonimizada): solo sale en «De baja», etiquetada aparte y sin acciones.
                const gone = /^baja-.+@usuarios\.viralizamos\.invalid$/.test(emails.get(c.user_id) ?? "");
                return (
                  <tr key={c.user_id} className="hover:bg-background/60">
                    <td className="px-4 py-2">
                      <Link href={`/app/admin/creadores/${c.user_id}`} className="font-medium hover:underline">
                        {c.display_name || "(sin nombre)"}
                      </Link>
                      {c.macro && <span className="badge ml-1.5 bg-brand-soft text-brand-ink">Macro</span>}
                      <div className="text-xs text-muted">{emails.get(c.user_id) ?? ""}{p?.country ? ` · ${p.country}` : ""}{c.city ? ` · ${c.city}` : ""}{ageFromBirthDate(c.birth_date) != null ? ` · ${ageFromBirthDate(c.birth_date)} años` : ""}{genderLabel(c.gender) ? ` · ${genderLabel(c.gender)}` : ""}{p?.status === "suspended" && !gone ? " · acceso bloqueado" : ""}</div>
                    </td>
                    <td className="px-4 py-2">
                      {main ? (
                        <a className="hover:underline" href={main.url ?? "#"} target="_blank" rel="noreferrer">
                          {main.platform} · @{main.handle}
                        </a>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                      {main && <div className="text-xs text-muted">{main.verified ? "verificado" : "sin verificar"}</div>}
                    </td>
                    <td className="px-4 py-2 text-right">{formatNumber(main?.median_views_30d)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-xs text-muted">
                      {(() => {
                        // El mismo rango que ve el creador al proponer (cpm-tiers.ts), por formato, antes de los topes de cada campaña.
                        const r = tierRangesFor(main?.median_views_30d);
                        if (!r) return "—";
                        return FORMATS.map((fm) => <div key={fm}>{FORMAT_INFO[fm].label}: <span className="text-foreground">{rangeText(r[fm].minCents, r[fm].maxCents)}</span></div>);
                      })()}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {(() => {
                        if (!minimums) return <span className="text-muted">No se pudo comprobar</span>;
                        const m = minimums.get(c.user_id);
                        if (!m) return belowAt.get(c.user_id) ? <span className="text-[11px] font-semibold text-warn">Enviado por debajo del mínimo el {formatDateEs(belowAt.get(c.user_id))}</span> : <span className="text-muted">—</span>;
                        const tone = m.status === "ok" ? "bg-ok/15 text-ok" : m.status === "below" ? "bg-warn/15 text-warn" : "bg-background text-muted";
                        return (
                          <>
                            <span className={`badge ${tone}`}>{MINIMUM_SHORT[m.status]}</span>
                            {m.followers != null && <div className="mt-0.5 text-[11px] text-muted">{formatNumber(m.followers)} seg. · {formatNumber(m.medianViews)} views</div>}
                            {m.status !== "ok" && m.overrideAt && c.review_status === "approved" && <div className="text-[11px] text-muted">aprobado con excepción</div>}
                            {belowAt.get(c.user_id) && <div className="text-[11px] font-semibold text-warn">Enviado por debajo del mínimo el {formatDateEs(belowAt.get(c.user_id))}</div>}
                          </>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-2 text-right">{formatEur(c.suggested_price_cents)}{c.suggested_override_cents != null && <div className="text-[11px] text-muted">manual</div>}</td>
                    <td className="px-4 py-2 text-right font-medium">{formatEur(c.price_cents)}</td>
                    <td className="px-4 py-2 text-xs text-muted">{c.audience_country ?? "ES"} · ×{Number(c.audience_factor ?? 1).toLocaleString("es-ES")}</td>
                    <td className="px-4 py-2">{gone ? <span className="badge bg-danger/15 text-danger">Dado de baja</span> : c.review_status === "rejected" && !c.rejected_final ? <span className="badge bg-warn/15 text-warn">Cambios pedidos</span> : <StatusBadge status={c.review_status} />}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">{!gone && <ViewAsButton userId={c.user_id} label="Ver panel" />} {!gone && canDelete && <DeleteCreatorButton id={c.user_id} name={c.display_name || emails.get(c.user_id) || "este creador"} small />}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination base="/app/admin/creadores" params={params} page={page} size={size} total={total} shown={creators.length} label="creadores" />
    </>
  );
}
