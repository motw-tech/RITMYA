import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Features, Hero, Section } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Para artistas y sellos",
  description: "Tu canción en decenas de cuentas reales. Presupuesto cerrado, aprobación de cada vídeo y creadores con cara.",
};

export default function ArtistasPage() {
  return (
    <>
      <Hero eyebrow="Para artistas y sellos" title="Tu canción en decenas de cuentas reales." intro="Publicas un brief con tu sound y un presupuesto. Creadores con cara solicitan, tú confirmas una shortlist y apruebas cada vídeo antes de que se publique.">
        <Link href="/registro?rol=artista" className="btn-primary">
          Lanzar una campaña
        </Link>
        <Link href="/contacto" className="btn-secondary">
          Hablar con nosotros (sellos)
        </Link>
      </Hero>

      <Section eyebrow="Qué recibes" title="Control sobre cada vídeo, sin gestionar a nadie">
        <Features
          items={[
            { title: "Creadores con cara", text: "Audiencia propia, no cuentas de edits. Ves sus métricas reales antes de elegir." },
            { title: "Apruebas antes de publicar", text: "Cada creador sube un borrador. Lo apruebas o pides cambios. Nada sale sin tu OK." },
            { title: "Presupuesto cerrado", text: "Pagas lo que fijas. Lo que no se usa vuelve a tu saldo para la siguiente campaña." },
            { title: "Precio por creador, claro", text: "Cada creador tiene su precio por vídeo y sus views esperadas. Rellenas tu presupuesto como una compra." },
            { title: "Verificación automática", text: "Comprobamos que cada vídeo usa tu sound, lleva el hashtag y sigue publicado a los 30 días." },
            { title: "Informe al cierre", text: "Vídeos, views a 7 y 30 días, CPM real y bonus pagados. Exportable para tu sello o tu manager." },
          ]}
        />
      </Section>

      <Section eyebrow="Cómo se forma el precio" title="Ejemplo con 1.500 €">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-border">
                <tr><td className="py-2">Presupuesto</td><td className="py-2 text-right font-semibold">1.500 €</td></tr>
                <tr><td className="py-2 text-muted">Viralizamos (20 %)</td><td className="py-2 text-right">300 €</td></tr>
                <tr><td className="py-2 text-muted">Fijos a creadores (80 % del neto)</td><td className="py-2 text-right">960 €</td></tr>
                <tr><td className="py-2 text-muted">Bolsa de bonus (20 % del neto)</td><td className="py-2 text-right">240 €</td></tr>
                <tr><td className="py-2">Estimación</td><td className="py-2 text-right font-semibold">~12 creadores · ~220.000 views · CPM ≈ 6,8 €</td></tr>
              </tbody>
            </table>
            <p className="help mt-3">La estimación depende de los creadores que confirmes. El bonus no usado vuelve a tu saldo.</p>
          </div>
          <div className="card">
            <h3 className="font-semibold">Frente al clipping</h3>
            <p className="mt-2 text-sm text-muted">Cientos de clips anónimos a CPM. Barato por view, pero sin cara, sin control del contenido y sin audiencia que siga al creador.</p>
            <h3 className="mt-5 font-semibold">Frente a una agencia</h3>
            <p className="mt-2 text-sm text-muted">Mismo tipo de creadores, pero con el precio por creador a la vista, sin mínimos de agencia y con todo el proceso en una pantalla.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Lanza tu primera campaña" text="Diez minutos para publicar el brief. Recibes la shortlist en 48 horas." primary={{ href: "/registro?rol=artista", label: "Lanzar una campaña" }} secondary={{ href: "/contacto", label: "Soy un sello, quiero hablar" }} />
    </>
  );
}
