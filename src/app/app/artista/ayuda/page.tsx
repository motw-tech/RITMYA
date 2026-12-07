import { Banner, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPanelContent } from "@/lib/config";
import { artistHelpVars, fillArtistHelp, getArtistHelp } from "@/lib/artist-help";
import { getCampaignFlow } from "@/lib/campaign-settings";

/** Ayuda del panel del artista (#249). El contenido se edita en Admin → Panel → Ayuda del artista. */
export default async function ArtistHelpPage() {
  await requireRole("artist");
  const [help, panel, flow] = await Promise.all([getArtistHelp(), getPanelContent(), getCampaignFlow()]);
  // {pay_when}: cuándo se paga un vídeo aprobado, según la configuración (pay_on); los plazos y reglas, de Parámetros.
  const vars = artistHelpVars(flow);
  const fill = (t: string) => fillArtistHelp(t, flow.pay_on, vars);
  const categories = [...new Set(help.faq.map((f) => f.category))];
  return (
    <>
      <Banner icon="help" title="Ayuda" subtitle={fill(help.intro)} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          {categories.map((cat) => (
            <Panel key={cat}>
              <SectionTitle icon="help">{cat}</SectionTitle>
              <div className="divide-y divide-border">
                {help.faq.filter((f) => f.category === cat).map((f, i) => (
                  <details key={i} className="group py-1">
                    <summary className="flex min-h-11 cursor-pointer items-center py-2 text-sm font-semibold text-foreground marker:text-brand">{fill(f.q)}</summary>
                    <p className="whitespace-pre-wrap pb-3 text-sm text-foreground/80">{fill(f.a)}</p>
                  </details>
                ))}
              </div>
            </Panel>
          ))}
        </div>
        <Panel className="h-fit">
          <SectionTitle icon="whatsapp">¿No lo encuentras?</SectionTitle>
          <p className="text-sm text-foreground/80">Escríbenos y te respondemos personas, no un bot.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {panel.support_email && <a href={`mailto:${panel.support_email}`} className="btn-secondary min-h-11 text-xs">{panel.support_email}</a>}
            {panel.support_whatsapp && <a href={`https://wa.me/${panel.support_whatsapp.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className="btn-primary min-h-11 text-xs">WhatsApp</a>}
          </div>
        </Panel>
      </div>
    </>
  );
}
