import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { getPricingParams } from "@/lib/config";
import { Wizard } from "./Wizard";
import { ensureProfile } from "@/lib/admin-users";

export default async function OnboardingPage() {
  const s = await requireRole("creator");
  const params = await getPricingParams();
  let bundle = await getMyCreator(s.userId);
  if (!bundle) {
    // La ficha de creador la crea un trigger al registrarse; si faltara (p. ej. alta por redes), la creamos aquí.
    // En modo vista no se escribe nada.
    if (!s.viewingAs) await ensureProfile(s.userId, "creator", s.profile.full_name ?? s.email.split("@")[0]);
    bundle = await getMyCreator(s.userId);
    if (!bundle) redirect("/app/sin-perfil");
  }
  const { creator, accounts } = bundle;
  const scrapingEnabled = !!process.env.APIFY_TOKEN;
  return (
    <div className="w-full max-w-2xl">
      <Wizard
        initialStep={Math.min(creator.onboarding_step, 4)}
        creator={{
          display_name: creator.display_name ?? s.profile.full_name ?? "",
          country: s.profile.country ?? "ES",
          niches: creator.niches,
          content_language: creator.content_language ?? "es",
          accepts_ugc: creator.accepts_ugc,
          audience_country: creator.audience_country ?? "ES",
          suggested_price_cents: creator.suggested_price_cents,
          price_cents: creator.price_cents,
          metrics_verified: creator.metrics_verified,
        }}
        accounts={accounts}
        params={params}
        scrapingEnabled={scrapingEnabled}
      />
    </div>
  );
}
