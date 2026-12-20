import { redirect } from "next/navigation";
import { getMyCreator, getMyCreatorFresh } from "@/lib/creators";
import { getCommissions, getCreatorMinimum, getPanelContent, getPricingParams, getTheme } from "@/lib/config";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { Wizard } from "./Wizard";
import { isAppRequest } from "@/lib/in-app";
import { ensureProfile } from "@/lib/admin-users";
import { requireOnboardingCreator } from "./gate";

export const metadata = { title: "Alta de creador" };

/** Medir un perfil con Apify puede tardar hasta ~80 s (#39). */
export const maxDuration = 90;

export default async function OnboardingPage() {
  // Como requireRole("creator"), pero sin mandar a /app/terminos a quien acepta los términos en el paso 1.
  const { session: s, termsPending } = await requireOnboardingCreator();
  const [params, minimum, commissions, panel, theme, inApp] = await Promise.all([getPricingParams(), getCreatorMinimum(), getCommissions(), getPanelContent(), getTheme(), isAppRequest()]);
  // «¿Crees que deberías cobrar más? Habla con nosotros»: WhatsApp de soporte o, si no hay, el email.
  const contactHref = panel.support_whatsapp
    ? `https://wa.me/${panel.support_whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent("Hola, creo que debería cobrar más por vídeo en Ritmya.")}`
    : panel.support_email
      ? `mailto:${panel.support_email}?subject=${encodeURIComponent("Mi precio por vídeo")}`
      : null;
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
    // En la web el asistente ocupa todo el ancho (barra superior con los pasos y contenido de hasta ~980 px).
    <div className={inApp ? "w-full max-w-2xl" : "flex w-full flex-1 flex-col"}>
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
        feePct={Number(commissions.creator_fee_pct) || 0}
        contactHref={contactHref}
        introVideoUrl={panel.onboarding_video_url || null}
        inApp={inApp}
        ritmya={{ invited: creator.admin_invited, fixedCents: creator.fixed_price_cents, code: creator.signup_code as "macro" | "music" | null, requestedCents: creator.requested_price_cents }}
        logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }}
      />
    </div>
  );
}
