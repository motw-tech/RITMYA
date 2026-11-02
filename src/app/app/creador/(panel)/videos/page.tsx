import Link from "next/link";
import { Banner, EmptyState } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";

export default async function CreatorVideos() {
  await requireRole("creator");
  return (
    <>
      <Banner icon="videos" title="Mis" highlight="vídeos" subtitle="Los vídeos que has enviado a cada campaña, su estado y lo que has cobrado por ellos." />
      <EmptyState
        icon="videos"
        title="Aún no has enviado ningún vídeo"
        text="Cuando entres en una campaña, aquí verás cada vídeo: en revisión, aprobado o con cambios, con su precio fijo y su bonus."
        action={<Link href="/app/creador/campanas" className="btn-primary">Ver campañas</Link>}
      />
    </>
  );
}
