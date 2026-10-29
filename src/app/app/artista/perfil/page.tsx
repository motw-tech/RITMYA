import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ArtistForm } from "./ArtistForm";

export default async function ArtistProfile() {
  const s = await requireRole("artist");
  const supabase = await createClient();
  const { data: artist } = await supabase.from("artists").select("*").eq("user_id", s.userId).maybeSingle();
  return (
    <>
      <PageTitle title="Mi perfil" intro="Datos de tu proyecto y de facturación." />
      <Card>
        <ArtistForm
          initial={{
            artist_name: artist?.artist_name ?? s.profile.full_name ?? "",
            type: artist?.type ?? "independent",
            spotify_url: artist?.spotify_url ?? "",
            instagram_url: artist?.instagram_url ?? "",
            tiktok_url: artist?.tiktok_url ?? "",
            fiscal_name: artist?.fiscal_name ?? "",
            fiscal_id: artist?.fiscal_id ?? "",
            fiscal_address: artist?.fiscal_address ?? "",
          }}
        />
      </Card>
    </>
  );
}
