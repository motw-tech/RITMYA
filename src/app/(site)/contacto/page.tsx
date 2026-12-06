import type { Metadata } from "next";
import { Hero, Section } from "@/components/site/ui";
import { getLegal, getNav, getPageMeta, getTheme } from "@/lib/config";
import { pageMetadata } from "@/lib/seo";
import { ContactForm } from "./ContactForm";

export async function generateMetadata(): Promise<Metadata> {
  return pageMetadata("contacto", { title: "Contacto", description: "Escríbenos: influencers, artistas, sellos y marcas.", path: "/contacto" });
}

export default async function ContactoPage() {
  const [nav, legal, theme, meta] = await Promise.all([getNav(), getLegal(), getTheme(), getPageMeta("contacto")]);
  const call = nav.contact_phone || nav.booking_url;
  return (
    <>
      <Hero
        eyebrow={meta.eyebrow || "Contacto"}
        title={meta.title || "Hablemos."}
        intro={meta.intro || (call ? "Para sellos y marcas con varias campañas, lo mejor es una llamada. Para todo lo demás, este formulario." : "Cuéntanos qué necesitas: influencers, artistas, sellos y marcas. Te respondemos por email.")}
      />
      <Section>
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="r-card p-6 sm:p-9 lg:col-span-8">
            <ContactForm responsible={legal.holder_name || theme.site_name} email={legal.holder_email || nav.footer_email} />
          </div>
          <aside className="r-card h-fit space-y-3 p-7 text-base text-muted lg:col-span-4" aria-label="Otras formas de contacto">
            <p className="r-mono text-[11px] text-brand-ink">Otras formas</p>
            {nav.footer_email && (
              <p>
                <a className="font-medium text-foreground hover:underline" href={`mailto:${nav.footer_email}`}>
                  {nav.footer_email}
                </a>
              </p>
            )}
            {nav.contact_phone && (
              <p className="mt-2">
                <a className="font-medium text-foreground hover:underline" href={`tel:${nav.contact_phone.replace(/[^\d+]/g, "")}`}>
                  {nav.contact_phone}
                </a>
              </p>
            )}
            {nav.booking_url && (
              <p className="mt-2">
                <a className="font-medium text-brand-ink hover:underline" href={nav.booking_url} target="_blank" rel="noopener noreferrer">
                  Reservar una llamada ↗
                </a>
              </p>
            )}
            <p className="r-mono border-t border-[var(--rule)] pt-4 text-[11px]">Respondemos en 24 horas laborables</p>
          </aside>
        </div>
      </Section>
    </>
  );
}
