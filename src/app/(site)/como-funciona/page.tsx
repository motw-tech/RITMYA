import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Hero, Section } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Cómo funciona",
  description: "El flujo completo de una campaña en Viralizamos: brief, solicitud, shortlist, confirmación, borrador, aprobación, publicación y pago.",
};

const steps = [
  { n: 1, title: "Brief", who: "Artista", time: "10 minutos", text: "Canción, qué se pide y qué no, hashtags, presupuesto y fecha límite. Lo revisamos en 24 horas." },
  { n: 2, title: "Solicitud", who: "Creadores", time: "Hasta la fecha límite", text: "Los creadores ven la campaña en su panel y solicitan con una propuesta de una o dos líneas." },
  { n: 3, title: "Shortlist", who: "Viralizamos", time: "48 horas", text: "Filtramos por nicho, idioma, views e historial y enviamos al artista una lista de 10 a 15 creadores." },
  { n: 4, title: "Confirmación", who: "Artista", time: "48 horas", text: "El artista marca a los creadores que quiere hasta cubrir su presupuesto. Confirmar es comprometer el pago. Si no responde, confirmamos por él." },
  { n: 5, title: "Borrador", who: "Creador", time: "5 días", text: "El creador graba y sube el borrador a la plataforma, no a TikTok." },
  { n: 6, title: "Aprobación", who: "Artista", time: "48 horas", text: "Aprueba o pide cambios, una sola ronda. Si no responde, se da por aprobado." },
  { n: 7, title: "Publicación y verificación", who: "Creador · automático", time: "48 horas", text: "El creador publica y pega el link. Comprobamos sound, hashtag, fecha y que esté público; y de nuevo a los 7 y 30 días." },
  { n: 8, title: "Pago y bonus", who: "Viralizamos", time: "48 horas · día 30", text: "El creador cobra su precio fijo a las 48 horas. A los 30 días, bonus a quien supere su objetivo y saldo sobrante de vuelta al artista." },
];

export default function ComoFuncionaPage() {
  return (
    <>
      <Hero eyebrow="Cómo funciona" title="Nada se publica sin aprobar. Nada se paga sin verificar." intro="Ocho pasos con plazos fijos. Cada uno tiene un responsable y un reloj; si alguien no responde, la campaña no se queda parada." />

      <Section>
        <ol className="space-y-4">
          {steps.map((s) => (
            <li key={s.n} className="card flex gap-5">
              <span className="font-display shrink-0 text-3xl font-bold text-brand">{String(s.n).padStart(2, "0")}</span>
              <div className="flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-semibold">{s.title}</h2>
                  <span className="text-xs text-muted">
                    {s.who} · {s.time}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="card mt-8 bg-brand-soft">
          <h3 className="font-semibold">Dos reglas que protegen a los dos lados</h3>
          <ul className="mt-2 space-y-1 text-sm text-muted">
            <li>• Solo hay una ronda de cambios. Si el borrador cumple el brief y el artista lo rechaza igualmente, el creador cobra el 50 %.</li>
            <li>• El vídeo debe seguir publicado 30 días. Si desaparece antes, el bonus se anula.</li>
          </ul>
        </div>
      </Section>

      <CtaBand title="¿Listo para probarlo?" primary={{ href: "/registro?rol=creador", label: "Soy creador" }} secondary={{ href: "/contacto", label: "Soy artista o sello: quiero hablar" }} />
      <p className="sr-only">
        <Link href="/precios">Precios</Link>
      </p>
    </>
  );
}
