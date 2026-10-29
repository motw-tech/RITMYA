import { PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { getList } from "@/lib/config";
import { CasesForm, type CaseRow } from "../_shared/ContentForms";

interface CaseItem {
  artist: string;
  song?: string;
  creators?: number;
  videos?: number;
  views?: number;
  cpm_eur?: number;
  note?: string;
}

export default async function Page() {
  await requireRole("admin");
  const cases = await getList<CaseItem>("public.cases");
  const rows: CaseRow[] = cases.map((c) => ({
    artist: c.artist ?? "",
    song: c.song ?? "",
    creators: c.creators != null ? String(c.creators) : "",
    videos: c.videos != null ? String(c.videos) : "",
    views: c.views != null ? String(c.views) : "",
    cpm_eur: c.cpm_eur != null ? String(c.cpm_eur) : "",
    note: c.note ?? "",
  }));
  return (
    <>
      <PageTitle title="Casos de éxito" intro="Las fichas de la página /casos: artista, canción y resultados de cada campaña real." />
      <CasesForm initial={rows} />
    </>
  );
}
