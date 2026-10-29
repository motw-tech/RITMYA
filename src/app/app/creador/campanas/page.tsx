import { Empty, PageTitle } from "@/components/app/ui";

export default function CreatorCampaigns() {
  return (
    <>
      <PageTitle title="Campañas disponibles" intro="Las campañas que encajan con tu nicho aparecerán aquí." />
      <Empty title="Todavía no hay campañas abiertas" text="Estamos cerrando las primeras. Te avisaremos por email en cuanto haya una que encaje contigo." />
    </>
  );
}
