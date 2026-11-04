import { Banner, Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgTypeLabel } from "@/lib/org-types";
import { OrgDataForm, RequestTeammate } from "./OrgPanelForms";

export default async function ArtistOrganization() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s.userId);
  if (!bundle) {
    return (
      <>
        <Banner icon="referrals" title="Tu" highlight="organización" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  const { org, members, membership } = bundle;
  return (
    <>
      <Banner icon="referrals" title={org.name} highlight="" subtitle={`${orgTypeLabel(org.type)} · ${members.length} persona${members.length > 1 ? "s" : ""} con acceso`} />
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Panel>
          <SectionTitle icon="user">Datos de la organización</SectionTitle>
          <OrgDataForm org={{ id: org.id, name: org.name, spotify_url: org.spotify_url, instagram_url: org.instagram_url, tiktok_url: org.tiktok_url, website: org.website, contact_email: org.contact_email, contact_phone: org.contact_phone, fiscal_name: org.fiscal_name, fiscal_id: org.fiscal_id, fiscal_address: org.fiscal_address }} />
        </Panel>
        <Panel>
          <SectionTitle icon="referrals">Equipo</SectionTitle>
          <ul className="divide-y divide-white/10 text-sm">
            {members.map((m) => (
              <li key={m.id} className="flex items-center gap-3 py-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand/20 text-xs font-bold text-brand">{(m.full_name ?? m.email)[0]?.toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{m.full_name ?? m.email}{m.id === membership.id ? <span className="ml-1 text-xs text-white/40">(tú)</span> : null}</p>
                  <p className="truncate text-xs text-white/50">{m.email}</p>
                </div>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/70">{m.role === "owner" ? "Responsable" : "Miembro"}</span>
              </li>
            ))}
          </ul>
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="mb-2 text-sm font-semibold">¿Alguien más de tu equipo necesita entrar?</p>
            <p className="mb-3 text-xs text-white/50">Cada persona usa su propia cuenta. Dinos quién y Viralizamos le manda su acceso.</p>
            <RequestTeammate orgId={org.id} />
          </div>
        </Panel>
      </div>
    </>
  );
}
