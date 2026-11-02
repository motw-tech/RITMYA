import { redirect } from "next/navigation";
import { Banner, Notice, Panel, SectionTitle, StatusPill } from "@/components/app/creator/ui";
import { requireRole } from "@/lib/auth";
import { getPricingParams } from "@/lib/config";
import { getMyCreator, primaryAccount } from "@/lib/creators";
import { createClient } from "@/lib/supabase/server";
import { AccessForms, BasicsForm, DangerZone, ProfileForm } from "./AccountForms";

export default async function CreatorAccount() {
  const s = await requireRole("creator");
  const [bundle, params, supabase] = await Promise.all([getMyCreator(s.userId), getPricingParams(), createClient()]);
  if (!bundle) redirect("/app/creador/onboarding");
  const { creator, accounts } = bundle;
  const { data: { user } } = await supabase.auth.getUser();
  const provider = (user?.app_metadata?.provider as string) ?? "email";
  const main = primaryAccount(accounts);

  return (
    <>
      <Banner icon="user" title="Mi" highlight="cuenta" subtitle="Tus datos, tu perfil de creador y tu acceso." action={<StatusPill status={creator.review_status} />} />

      {creator.review_status === "rejected" && (
        <div className="mb-6">
          <Notice tone="danger" title="Nos faltan cambios para aprobarte">{creator.review_note || "Revisa tu perfil y vuelve a enviarlo."}</Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <SectionTitle icon="user">Tus datos</SectionTitle>
          <BasicsForm userId={s.userId} initial={{ display_name: creator.display_name ?? s.profile.full_name ?? "", country: s.profile.country ?? "ES", avatar_url: creator.avatar_url }} />
        </Panel>
        <Panel>
          <SectionTitle icon="shield">Acceso</SectionTitle>
          <AccessForms email={s.email} provider={provider} />
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="sparkles">Perfil de creador y precio</SectionTitle>
          <ProfileForm
            initial={{ niches: creator.niches, content_language: creator.content_language ?? "es", audience_country: creator.audience_country ?? "ES" }}
            params={params}
            views30={main?.median_views_30d ?? 0}
            suggestedCents={creator.suggested_price_cents}
            priceCents={creator.price_cents}
            reviewStatus={creator.review_status}
          />
        </Panel>
        <Panel className="lg:col-span-2">
          <SectionTitle icon="alert">Sesión y cuenta</SectionTitle>
          <DangerZone />
        </Panel>
      </div>
    </>
  );
}
