import type { Metadata } from "next";
import { Hero, Section } from "@/components/site/ui";
import { ContactForm } from "./ContactForm";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Escríbenos: creadores, artistas, sellos y marcas.",
};

export default function ContactoPage() {
  return (
    <>
      <Hero eyebrow="Contacto" title="Hablemos." intro="Para sellos y marcas con varias campañas, lo mejor es una llamada. Para todo lo demás, este formulario." />
      <Section>
        <div className="grid gap-8 md:grid-cols-3">
          <div className="md:col-span-2">
            <ContactForm />
          </div>
          <aside className="card h-fit text-sm text-muted">
            <p>
              <a className="font-medium text-foreground hover:underline" href="mailto:hola@viralizamos.es">
                hola@viralizamos.es
              </a>
            </p>
            <p className="mt-2">Respondemos en 24 horas laborables.</p>
          </aside>
        </div>
      </Section>
    </>
  );
}
