import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { DEFAULT_PANEL, getCommissions, getPanelContent } from "@/lib/config";
import { mismatchedPercents } from "@/lib/panel-content";
import { PanelForm } from "./PanelForm";

export default async function AdminPanelContent() {
  await requireRole("admin");
  const [panel, com] = await Promise.all([getPanelContent(), getCommissions()]);
  // Aviso si algún texto de cobros lleva escrito un % distinto del de gestión configurado (#106).
  const texts = [panel.payout_note, panel.invoice_note, ...panel.help_faq.filter((f) => f.category === "Cobros").map((f) => f.a)];
  const wrong = [...new Set(texts.flatMap((t) => mismatchedPercents(t.replaceAll("{fee_pct}", ""), com.creator_withdraw_pct)))];
  return (
    <>
      <PageTitle title="Panel de creador" intro="Lo que ven los creadores dentro de su panel: enlace a la comunidad, textos de cobros y estadísticas, y el centro de ayuda (normas, preguntas y guías)." />
      <p className="mb-4 text-xs text-muted">
        En los textos de cobros puedes usar <code>{"{fee_pct}"}</code> (% de gestión, ahora {com.creator_withdraw_pct} %), <code>{"{payout_min}"}</code> (mínimo de cobro) y <code>{"{payout_days}"}</code>: se sustituyen solos con los valores de Parámetros.
        {wrong.length ? <strong className="ml-1 text-warn">Ojo: hay textos de cobros con un porcentaje escrito a mano ({wrong.join(" %, ")} %) distinto del {com.creator_withdraw_pct} % configurado. Cámbialo por {"{fee_pct}"}.</strong> : null}
      </p>
      <PanelForm initial={panel} defaults={DEFAULT_PANEL} />
    </>
  );
}
