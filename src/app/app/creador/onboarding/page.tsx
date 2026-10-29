import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { getPricingParams } from "@/lib/config";
import { Wizard } from "./Wizard";

export default async function OnboardingPage() {
  const s = await requireRole("creator");
  const [bundle, params] = await Promise.all([getMyCreator(s.userId), getPricingParams()]);
  if (!bundle) redirect("/app");
  const { creator, accounts } = bundle;
  const scrapingEnabled = !!process.env.APIFY_TOKEN;
  return (
    <div className="mx-auto max-w-2xl">
      <Wizard
        initialStep={Math.min(creator.onboarding_step, 4)}
        creator={{
          display_name: creator.display_name ?? s.profile.full_name ?? "",
          country: s.profile.country ?? "ES",
          niches: creator.niches,
          content_language: creator.content_language ?? "es",
          accepts_ugc: creator.accepts_ugc,
          portfolio_urls: creator.portfolio_urls,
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
