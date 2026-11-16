import { redirect } from "next/navigation";
import { getMyCreator, getMyCreatorFresh } from "@/lib/creators";
import { getCreatorMinimum, getPricingParams } from "@/lib/config";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { Wizard } from "./Wizard";
import { ensureProfile } from "@/lib/admin-users";
import { requireOnboardingCreator } from "./gate";

export const metadata = { title: "Alta de creador" };

/** Medir un perfil con Apify puede tardar hasta ~80 s (#39). */
export const maxDuration = 90;

export default async function OnboardingPage() {
  // Como requireRole("creator"), pero sin mandar a /app/terminos a quien acepta los términos en el paso 1.
  const { session: s, termsPending } = await requireOnboardingCreator();
  const [params, minimum] = await Promise.all([getPricingParams(), getCreatorMinimum()]);
  let bundle = await getMyCreator(s.userId);
  if (!bundle) {
    // La ficha de creador la crea un trigger al registrarse; si faltara (p. ej. alta por redes), la creamos aquí.
    // En modo vista no se escribe nada.
    if (!s.viewingAs) await ensureProfile(s.userId, "creator", s.profile.full_name ?? s.email.split("@")[0]);
    bundle = await getMyCreatorFresh(s.userId);
    if (!bundle) redirect("/app/sin-perfil");
  }
  const { creator, accounts } = bundle;
  // El asistente es solo para perfiles sin enviar: el resto edita desde su panel (#110).
  if (creator.review_status !== "incomplete") redirect("/app/creador");
  return (
    <div className="w-full max-w-2xl">
      <Wizard
        initialStep={Math.min(creator.onboarding_step, 4)}
        termsPending={termsPending}
        creator={{
          display_name: creator.display_name ?? s.profile.full_name ?? "",
          country: s.profile.country ?? "ES",
          niches: creator.niches,
          favorite_artists: creator.favorite_artists ?? [],
          content_language: creator.content_language ?? "es",
          audience_country: creator.audience_country ?? "ES",
          price_cents: creator.price_cents,
          fiscal_kind: ((creator.fiscal as { kind?: string } | null)?.kind) ?? "",
          city: creator.city ?? "",
          birth_date: creator.birth_date ?? "",
          gender: creator.gender ?? "",
        }}
        accounts={accounts}
        params={params}
        minimum={minimum}
        scrapingEnabled={scrapingEnabled()}
      />
    </div>
  );
}
