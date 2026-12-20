import { Banner, Notice, Panel, SectionTitle } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getMyOrg } from "@/lib/orgs";
import { orgTypeLabel } from "@/lib/org-types";
import { memberCan } from "@/lib/campaign-rules";
import { AddTeammate, OrgDataForm, TeamList } from "./OrgPanelForms";

export default async function ArtistOrganization() {
  const s = await requireRole("artist");
  const bundle = await getMyOrg(s);
  if (!bundle) {
    return (
      <>
        <Banner icon="referrals" title="Tu" highlight="organización" />
        <Notice tone="warn" title="Tu cuenta no pertenece a ninguna organización">Escríbenos y te añadimos al equipo.</Notice>
      </>
    );
  }
  const { org, members, membership } = bundle;
  const active = members.filter((m) => m.status === "active");
  const invited = members.filter((m) => m.status === "invited");
  const isOwner = memberCan(membership.role, "team");
  const hasOwner = active.some((m) => m.role === "owner");
  return (
    <>
      <Banner icon="referrals" title="Equipo" subtitle={`${org.name} · ${orgTypeLabel(org.type)} · ${active.length} persona${active.length === 1 ? "" : "s"} con acceso${invited.length ? ` · ${invited.length} invitación${invited.length === 1 ? "" : "es"} pendiente${invited.length === 1 ? "" : "s"}` : ""}`} />
      {!hasOwner && <div className="mb-6"><Notice tone="warn" title="Tu organización no tiene responsable">Pide a Ritmya que nombre a alguien responsable: es quien gestiona el equipo, los datos y el dinero.</Notice></div>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="user">Datos de la organización</SectionTitle>
          <OrgDataForm canEdit={isOwner} org={{ id: org.id, name: org.name, spotify_url: org.spotify_url, instagram_url: org.instagram_url, tiktok_url: org.tiktok_url, website: org.website, contact_email: isOwner ? org.contact_email : null, contact_phone: isOwner ? org.contact_phone : null, fiscal_name: isOwner ? org.fiscal_name : null, fiscal_id: isOwner ? org.fiscal_id : null, fiscal_address: isOwner ? org.fiscal_address : null }} />
        </Panel>
        <Panel>
          <SectionTitle icon="referrals">Equipo</SectionTitle>
          <p className="mb-3 text-xs text-muted">El <strong className="text-foreground/80">responsable</strong> gestiona el equipo y el dinero. Los <strong className="text-foreground/80">miembros</strong> crean campañas y deciden propuestas; aprueban vídeos solo si el responsable se lo permite.</p>
          <TeamList orgId={org.id} canManage={isOwner} members={members.map((m) => ({ id: m.id, email: m.email, full_name: m.full_name, role: m.role, status: m.status, can_review_videos: m.can_review_videos, isMe: m.id === membership.id }))} />
          <div className="mt-4 border-t border-border pt-4">
            <p className="mb-2 text-sm font-semibold">{isOwner ? "Dar acceso a alguien más" : "¿Alguien más de tu equipo necesita entrar?"}</p>
            <p className="mb-3 text-xs text-muted">{isOwner ? "Le enviamos un enlace para entrar con su propia cuenta." : "Avisamos al responsable para que le dé acceso."}</p>
            <AddTeammate orgId={org.id} canInvite={isOwner} />
          </div>
        </Panel>
      </div>
    </>
  );
}
