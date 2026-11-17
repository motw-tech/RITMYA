import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { hasPermission } from "@/lib/admin-permissions";
import { DEFAULT_PANEL, getCommissions, readPanelConfig } from "@/lib/config";
import { mismatchedPercents } from "@/lib/panel-content";
import { PanelForm } from "./PanelForm";

export default async function AdminPanelContent() {
  const s = await requireRole("admin");
  // Guardar exige «Cambiar parámetros» (config.edit): sin él se ven los textos con los controles desactivados.
  const canEdit = hasPermission(s.profile, "config.edit");
  const [cfg, com] = await Promise.all([readPanelConfig(), getCommissions()]);
  // Si no se pueden leer los textos, se dice y no se enseña el formulario con los de ejemplo (un «Guardar» los pisaría).
  if (!cfg.ok) {
    return (
      <>
        <PageTitle title="Panel de creador" />
        <div role="alert" className="card border-danger/40 text-sm">
          <p className="font-semibold text-danger">No se han podido leer los textos actuales del panel.</p>
          <p className="mt-1 text-muted">Para no sustituirlos por los de ejemplo, no se puede guardar nada hasta que se lean bien. Recarga la página en un momento. Detalle: {cfg.error}</p>
        </div>
      </>
    );
  }
  const panel = cfg.panel;
  // Aviso si algún texto de cobros lleva escrito un % distinto del de gestión configurado (#106).
  const texts = [panel.payout_note, panel.invoice_note, ...panel.help_faq.filter((f) => f.category === "Cobros").map((f) => f.a)];
  const wrong = [...new Set(texts.flatMap((t) => mismatchedPercents(t.replaceAll("{fee_pct}", ""), com.early_payout_pct)))];
  return (
    <>
      <PageTitle title="Panel de creador" intro="Lo que ven los creadores dentro de su panel: enlace a la comunidad, textos de cobros y estadísticas, y el centro de ayuda (normas, preguntas y guías)." />
      <p className="mb-4 text-xs text-muted">
        En los textos de cobros puedes usar <code>{"{fee_pct}"}</code> (% de cobro anticipado, ahora {com.early_payout_pct} %), <code>{"{payout_wait}"}</code> (días para cobrar sin comisión), <code>{"{payout_min}"}</code> (mínimo de cobro), <code>{"{early_min}"}</code> (mínimo del cobro anticipado, ahora {com.early_payout_min_eur} €), <code>{"{bank_fee}"}</code> (€ por cobro a un banco que no es Revolut, ahora {com.bank_transfer_fee_eur} €) y <code>{"{payout_days}"}</code> («cuando quieras»); en la ayuda, también <code>{"{pay_when}"}</code> (cuándo pasa el precio del vídeo al saldo), <code>{"{publish_days}"}</code> (días para publicar), <code>{"{expire_days}"}</code> (días de margen antes de que caduque un aprobado sin pagar) y <code>{"{bonus_day}"}</code> (día del bonus): se sustituyen solos con los valores de Parámetros.
        {wrong.length ? <strong className="ml-1 text-warn">Ojo: hay textos de cobros con un porcentaje escrito a mano ({wrong.join(" %, ")} %) distinto del {com.early_payout_pct} % configurado. Cámbialo por {"{fee_pct}"}.</strong> : null}
      </p>
      {!canEdit && <p role="status" className="mb-4 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-muted">Solo puedes consultar: no tienes el permiso «Cambiar parámetros».</p>}
      <fieldset disabled={!canEdit} className="contents">
        <PanelForm initial={panel} defaults={DEFAULT_PANEL} version={cfg.updatedAt} />
      </fieldset>
    </>
  );
}
