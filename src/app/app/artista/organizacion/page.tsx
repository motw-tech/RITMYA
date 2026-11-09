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
      <Banner icon="referrals" title={org.name} subtitle={`${orgTypeLabel(org.type)} · ${active.length} persona${active.length === 1 ? "" : "s"} con acceso${invited.length ? ` · ${invited.length} invitación${invited.length === 1 ? "" : "es"} pendiente${invited.length === 1 ? "" : "s"}` : ""}`} />
      {!hasOwner && <div className="mb-6"><Notice tone="warn" title="Tu organización no tiene responsable">Pide a Ritmya que nombre a alguien responsable: es quien gestiona el equipo, los datos y el dinero.</Notice></div>}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel>
          <SectionTitle icon="user">Datos de la organización</SectionTitle>
          <OrgDataForm canEdit={isOwner} org={{ id: org.id, name: org.name, spotify_url: org.spotify_url, instagram_url: org.instagram_url, tiktok_url: org.tiktok_url, website: org.website, contact_email: org.contact_email, contact_phone: org.contact_phone, fiscal_name: org.fiscal_name, fiscal_id: org.fiscal_id, fiscal_address: org.fiscal_address }} />
        </Panel>
        <Panel>
          <SectionTitle icon="referrals">Equipo</SectionTitle>
          <p className="mb-3 text-xs text-white/60"><strong className="text-white/80">Responsable:</strong> equipo, datos de la organización y dinero (ampliar la bolsa y anular ampliaciones pendientes, cancelar o terminar campañas, anular aprobaciones) y aprobar vídeos. <strong className="text-white/80">Miembro:</strong> propone y edita campañas y decide propuestas.</p>
          <p className="mb-3 text-xs text-white/60"><strong className="text-white/80">Aprobar vídeos</strong> (aprobar, pedir cambios o rechazar borradores y dar por buena una publicación) paga al creador con la bolsa, así que es un permiso de cada persona: el responsable siempre puede y {isOwner ? "tú decides qué miembros pueden" : "decide qué miembros pueden"}. Los miembros no lo tienen salvo que el responsable se lo active, también quienes ya estaban en el equipo.</p>
          <TeamList orgId={org.id} canManage={isOwner} members={members.map((m) => ({ id: m.id, email: m.email, full_name: m.full_name, role: m.role, status: m.status, can_review_videos: m.can_review_videos, isMe: m.id === membership.id }))} />
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="mb-2 text-sm font-semibold">{isOwner ? "Dar acceso a alguien más" : "¿Alguien más de tu equipo necesita entrar?"}</p>
            <p className="mb-3 text-xs text-white/60">{isOwner ? "Cada persona usa su propia cuenta. Le enviamos un enlace para entrar; aparece como invitación pendiente hasta que la acepta en su panel." : "Cada persona usa su propia cuenta. Avisamos al responsable de tu organización para que le dé acceso."}</p>
            <AddTeammate orgId={org.id} canInvite={isOwner} />
          </div>
        </Panel>
      </div>
    </>
  );
}
