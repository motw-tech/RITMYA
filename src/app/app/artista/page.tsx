import Link from "next/link";
import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export default async function ArtistHome() {
  const s = await requireRole("artist");
  const supabase = await createClient();
  const { data: artist } = await supabase.from("artists").select("*").eq("user_id", s.userId).maybeSingle();
  const complete = !!artist?.artist_name && !!artist?.fiscal_name;

  return (
    <>
      <PageTitle title={`Hola, ${artist?.artist_name ?? s.profile.full_name ?? ""}`} intro="Tu panel para lanzar campañas con creadores." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Lanzar una campaña">
          <p className="text-sm text-muted">Estamos terminando el asistente de campañas. Mientras tanto, cuéntanos qué quieres lanzar y la preparamos contigo.</p>
          <Link href="/contacto" className="btn-primary mt-4">
            Contarnos la campaña
          </Link>
        </Card>
        <Card title="Tu perfil">
          <p className="text-sm text-muted">{complete ? "Perfil completo." : "Completa tu perfil (nombre artístico, enlaces y datos de facturación) para poder publicar campañas."}</p>
          <Link href="/app/artista/perfil" className="btn-secondary mt-4">
            {complete ? "Ver perfil" : "Completar perfil"}
          </Link>
        </Card>
      </div>
    </>
  );
}
