import type { Metadata } from "next";
import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { Logo } from "@/components/Logo";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCommissions, getTheme } from "@/lib/config";
import { siteUrl } from "@/lib/env";
import { formatDateEs } from "@/lib/dates";
import { formatMoney, formatNumber, VIEWS_CPM } from "@/lib/pricing";
import { computeProposal, discountText, listDiscountPct, prizeCapFromConfig, VAT_PCT, PROPOSAL_TOKEN_RE, readGeneralDiscount, readLines, todayMadrid } from "@/lib/proposals";
import { AcceptButton, PrintButton } from "./ProposalButtons";
import { getSession } from "@/lib/auth";

/** Propuesta por su enlace (clave de servicio: la tabla solo la leen los admins). */
const load = cache(async (token: string) => {
  if (!(token.length <= 120 && PROPOSAL_TOKEN_RE.test(token))) return null;
  const { data, error } = await createAdminClient().from("proposals").select("*").eq("token", token).maybeSingle();
  if (error) throw new Error(`propuesta: ${error.message}`);
  return data;
});

/** Enlace anterior a «solo el nombre» (p. ej. «alo-bbs4r6ad»): adónde se movió, para que los ya enviados sigan valiendo. */
const movedTo = cache(async (token: string) => {
  if (!(token.length <= 120 && PROPOSAL_TOKEN_RE.test(token))) return null;
  const { data, error } = await createAdminClient().from("proposals").select("token").eq("previous_token", token).maybeSingle();
  if (error) throw new Error(`propuesta: ${error.message}`);
  return data?.token ?? null;
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const p = await load((await params).token);
  return { title: p ? `Propuesta para ${p.recipient_company || p.recipient_name}` : "Propuesta", robots: { index: false, follow: false } };
}

const day = (ymd: string) => formatDateEs(`${ymd}T12:00:00Z`);

/** Página pública de una propuesta comercial: con la marca, lista para imprimir o guardar en PDF y aceptar. */
export default async function ProposalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [p, theme, viewer, commissions] = await Promise.all([load(token), getTheme(), getSession().catch(() => null), getCommissions()]);
  // Los borradores solo los ve el admin (auditoría 14/11/2026).
  if (p && p.status === "draft" && viewer?.profile.role !== "admin") notFound();
  if (!p) {
    const moved = await movedTo(token);
    if (moved) permanentRedirect(`/propuesta/${moved}`);
    notFound();
  }
  const general = readGeneralDiscount(p);
  const cap = prizeCapFromConfig(commissions.prize_pool_max_eur);
  const t = computeProposal(readLines(p.lines), general, Number(p.prize_pct), cap);
  const today = todayMadrid();
  const expired = p.status !== "accepted" && p.valid_until < today;
  const who = p.recipient_company || p.recipient_name;
  const total = formatMoney(t.total_with_vat_cents);
  const service = t.lines.find((l) => l.kind === "service");
  const site = siteUrl().replace(/^https?:\/\//, "");

  return (
    <main className="min-h-screen bg-background px-4 py-8 print:bg-white print:p-0">
      {/* A4 con márgenes al imprimir; sin botones ni fondo. */}
      <style>{"@page { size: A4; margin: 16mm 14mm; } @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }"}</style>
      <article className="mx-auto max-w-3xl rounded-[var(--radius-card,16px)] border border-border bg-surface px-5 py-8 shadow-sm sm:px-10 print:max-w-none print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-6">
          <div>
            <Logo href="/" image={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} />
            <p className="eyebrow mt-4">Propuesta comercial</p>
            <h1 className="font-display mt-1 text-3xl font-bold tracking-tight">Para {who}</h1>
            {p.recipient_company && <p className="text-muted">A la atención de {p.recipient_name}</p>}
          </div>
          <dl className="text-right text-sm">
            <dt className="text-muted">Fecha</dt>
            <dd className="font-medium">{formatDateEs(p.sent_at ?? p.created_at)}</dd>
            <dt className="mt-2 text-muted">Válida hasta</dt>
            <dd className={`font-medium ${expired ? "text-danger" : ""}`}>{day(p.valid_until)}</dd>
          </dl>
        </header>

        <section className="py-6">
          <p className="text-lg leading-relaxed">
            Campaña con creadores de TikTok para mover tu música: los creadores se apuntan, nosotros cuidamos que encajen y solo se paga por los vídeos publicados.
          </p>
        </section>

        <section aria-labelledby="precio" className="break-inside-avoid">
          <h2 id="precio" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Precio</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted"><th className="py-2 font-medium">Concepto</th><th className="py-2 text-right font-medium">Importe</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {t.lines.map((l, i) => (
                <tr key={i} className="align-top">
                  <td className="py-3 pr-4">
                    <p className="font-medium">{l.label}{l.qty > 1 && <span className="font-normal text-muted"> · {l.qty} × {formatMoney(l.unit_cents)}</span>}</p>
                    {l.detail && <p className="mt-0.5 text-muted">{l.detail}</p>}
                    {listDiscountPct(l) != null && <p className="mt-0.5 text-ok">Pack con un {listDiscountPct(l)} % de descuento: por separado serían {formatMoney(l.list_cents! * l.qty)}.</p>}
                    {l.discount && l.discount_cents > 0 && <p className="mt-0.5 text-ok">{listDiscountPct(l) != null ? "Y además, descuento" : "Descuento"} {discountText(l.discount, formatMoney)}</p>}
                  </td>
                  <td className="py-3 text-right tabular-nums">
                    {l.discount_cents + l.list_saving_cents > 0 && <span className="block text-muted line-through">{formatMoney(l.subtotal_cents + l.list_saving_cents)}</span>}
                    <span className="font-medium">{formatMoney(l.total_cents)}</span>
                  </td>
                </tr>
              ))}
              {general && t.discount_cents > 0 && (
                <tr>
                  <td className="py-3 pr-4 text-ok">Descuento sobre el total{general.kind === "pct" ? ` (${discountText(general, formatMoney)})` : ""}</td>
                  <td className="py-3 text-right tabular-nums text-ok">−{formatMoney(t.discount_cents)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-foreground">
                <td className="pt-3 font-semibold">Total</td>
                <td className="pt-3 text-right text-lg font-semibold tabular-nums">{formatMoney(t.total_cents)} <span className="text-sm font-normal text-muted">+ IVA</span></td>
              </tr>
              <tr>
                <td className="pt-1 text-muted">IVA ({VAT_PCT} %)</td>
                <td className="pt-1 text-right tabular-nums text-muted">{formatMoney(t.vat_cents)}</td>
              </tr>
              <tr>
                <td className="pt-3 text-base font-semibold">Total con IVA</td>
                <td className="pt-3 text-right text-2xl font-bold tabular-nums">{total}</td>
              </tr>
              {t.savings_cents > 0 && (
                <tr><td colSpan={2} className="pt-1 text-right text-sm text-ok">Te ahorras {formatMoney(t.savings_cents)} (sin IVA)</td></tr>
              )}
            </tfoot>
          </table>
        </section>

        {t.budget_cents > 0 && (
          <section aria-labelledby="incluye" className="mt-8 break-inside-avoid">
            <h2 id="incluye" className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Qué consigues con {formatMoney(t.budget_cents)}</h2>
            <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
              {t.views && (
                <div className="rounded-xl bg-brand-soft p-4 print:border print:border-border">
                  <p className="text-xs font-semibold uppercase tracking-wide text-brand-ink">Views estimadas</p>
                  <p className="font-display mt-1 text-2xl font-bold">{formatNumber(t.views.min)} – {formatNumber(t.views.max)}</p>
                  <p className="mt-1 text-xs text-muted">Entre {formatMoney(VIEWS_CPM.max * 100)} y {formatMoney(VIEWS_CPM.min * 100)} por cada 1.000 views, según los creadores que entren.</p>
                </div>
              )}
              <div className="rounded-xl bg-background p-4 print:border print:border-border">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Premios para creadores</p>
                <p className="font-display mt-1 text-2xl font-bold">{formatMoney(t.prizes_cents)}</p>
                <p className="mt-1 text-xs text-muted">El {formatNumber(Number(p.prize_pct))} % del presupuesto{cap < Number.MAX_SAFE_INTEGER ? ` (hasta ${formatMoney(cap)})` : ""} premia a los mejores creadores del ranking de la campaña: compiten por hacerlo mejor.</p>
              </div>
            </div>
            <ul className="mt-4 space-y-1.5 text-sm">
              <li>✓ Creadores reales de TikTok, revisados uno a uno.</li>
              <li>✓ Solo se paga por los vídeos publicados: lo que no se gasta sigue siendo tuyo.</li>
              <li>✓ Panel para seguir la campaña en directo: vídeos, views y gasto.</li>
              {service && <li>✓ {service.service === "all" ? "Creamos el trend, revisamos los perfiles y aprobamos el contenido por ti." : service.service === "trend" ? "Creamos el trend y la descripción para los creadores." : "Revisamos los perfiles y aprobamos el contenido por ti."}</li>}
            </ul>
          </section>
        )}

        {p.notes && (
          <section aria-labelledby="notas" className="mt-8 break-inside-avoid">
            <h2 id="notas" className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Notas</h2>
            <p className="whitespace-pre-line text-sm leading-relaxed">{p.notes}</p>
          </section>
        )}

        <section className="mt-10 rounded-xl border border-border p-5 print:hidden">
          {p.status === "accepted" ? (
            <p className="font-medium text-ok">Propuesta aceptada{p.accepted_at ? ` el ${formatDateEs(p.accepted_at)}` : ""}. ¡Gracias! Te escribimos para ponerla en marcha.</p>
          ) : expired ? (
            <p className="text-sm">Esta propuesta caducó el {day(p.valid_until)}. Escríbenos y te preparamos una nueva.</p>
          ) : p.status !== "sent" || !p.recipient_email ? (
            // Borrador (solo lo ve el admin) o sin email: no se puede aceptar desde aquí (acceptProposal lo rechazaría).
            <p className="text-sm">¿Te encaja? Escríbenos y la ponemos en marcha.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm">¿Te encaja? Acéptala y te escribimos para ponerla en marcha.</p>
              <AcceptButton token={token} total={total} askEmail />
            </div>
          )}
          <div className="mt-4 border-t border-border pt-4">
            <PrintButton />
          </div>
        </section>

        <footer className="mt-10 border-t border-border pt-4 text-xs text-muted">
          {theme.site_name || "Ritmya"} · {site}
        </footer>
      </article>
    </main>
  );
}
