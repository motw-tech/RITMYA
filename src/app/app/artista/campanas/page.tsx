import { Empty, PageTitle } from "@/components/app/ui";

export default function ArtistCampaigns() {
  return (
    <>
      <PageTitle title="Mis campañas" />
      <Empty title="Todavía no tienes campañas" text="El asistente de campañas llega en la fase 2. Escríbenos y la lanzamos contigo." />
    </>
  );
}
