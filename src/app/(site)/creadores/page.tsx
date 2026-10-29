import type { Metadata } from "next";
import Link from "next/link";
import { CtaBand, Features, Hero, Section } from "@/components/site/ui";

export const metadata: Metadata = {
  title: "Para creadores",
  description: "Cobra por vídeo con artistas y marcas. Tú fijas tu precio, sin exclusividad, pago a 48 horas.",
};

export default function CreadoresPage() {
  return (
    <>
      <Hero eyebrow="Para creadores" title="Cobra por vídeo. Tu precio, tu contenido." intro="Artistas y sellos publican campañas con su canción. Tú solicitas las que te encajan, grabas a tu manera y cobras un precio fijo cuando el vídeo se aprueba.">
        <Link href="/registro?rol=creador" className="btn-primary">
          Crear mi perfil
        </Link>
        <Link href="/como-funciona" className="btn-secondary">
          Ver cómo funciona
        </Link>
      </Hero>

      <Section eyebrow="Qué ganas" title="Lo que cambia respecto al clipping">
        <Features
          items={[
            { title: "Precio fijo por vídeo", text: "Nada de cobrar por views. Fijas tu precio y es lo que cobras cuando el vídeo se aprueba." },
            { title: "Pago a 48 horas", text: "Pegas el link, lo verificamos y a las 48 horas tienes el dinero. Sin facturas, sin perseguir." },
            { title: "Sin exclusividad", text: "Participas en las campañas que quieras. Sigues trabajando con quien quieras." },
            { title: "Bonus por rendimiento", text: "Si tu vídeo dobla tu media de views, cobras un bonus. Si no, cobras lo pactado igual." },
            { title: "Apruebas antes de publicar", text: "Subes un borrador. El artista aprueba o pide una ronda de cambios como máximo. Tu cuenta no se expone a vídeos que luego se borran." },
            { title: "Tu perfil es tu escaparate", text: "Los artistas ven tus métricas reales, tu nicho y tu portfolio. Los que ya han trabajado contigo te vuelven a invitar." },
          ]}
        />
      </Section>

      <Section eyebrow="Requisitos" title="Qué pedimos para entrar">
        <ul className="grid gap-4 md:grid-cols-3">
          {[
            "Cuenta activa en TikTok, Instagram o YouTube, con vídeos publicados en los últimos 30 días.",
            "Contenido con cara: tú delante de la cámara, no edits anónimos.",
            "Una media razonable de views. No hace falta ser grande; hace falta ser real.",
          ].map((t) => (
            <li key={t} className="card text-sm text-muted">
              {t}
            </li>
          ))}
        </ul>
      </Section>

      <Section eyebrow="Tu precio" title="Cómo calculamos el precio sugerido">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="card">
            <p className="text-muted">
              Leemos las views de tus vídeos de los últimos 30 días y tomamos la <strong className="text-foreground">mediana</strong>, no la media: un vídeo viral aislado no debe fijar tu precio, ni para bien ni para mal.
            </p>
            <p className="mt-3 text-muted">
              Precio sugerido = mediana de views × 5 € por cada 1.000. Lo redondeamos a múltiplos de 5 € y tú puedes dejarlo entre la mitad y el doble.
            </p>
          </div>
          <div className="card bg-brand-soft">
            <p className="eyebrow">Ejemplo</p>
            <p className="mt-2 text-3xl font-bold">18.000 views → 90 € por vídeo</p>
            <p className="mt-2 text-sm text-muted">Con bonus posible de 27 € si el vídeo supera las 36.000 views a los 30 días.</p>
          </div>
        </div>
      </Section>

      <CtaBand title="Crea tu perfil en tres minutos" text="Conecta tu cuenta, elige tu nicho y fija tu precio. Nosotros revisamos tu perfil en 24 horas." primary={{ href: "/registro?rol=creador", label: "Crear mi perfil" }} />
    </>
  );
}
