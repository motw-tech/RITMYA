import Link from "next/link";
import { Banner, Panel, SectionTitle } from "@/components/app/creator/ui";
import { Icon } from "@/components/app/icons";
import { requireRole } from "@/lib/auth";
import { getCommissions } from "@/lib/config";

export const metadata = { title: "Cómo funciona el ranking" };

/** Explicación de la bolsa de premios de cada campaña (reunión del 09/11/2026): sin porcentajes de la campaña. */
export default async function PrizesExplained() {
  await requireRole("creator");
  const c = await getCommissions();
  const pool = c.prize_first_pct + c.prize_second_pct + c.prize_third_pct;
  // Parte del premio de cada puesto (p. ej. 2,5 / 1,5 / 1 de un 5 % → la mitad, el 30 % y el 20 %).
  const share = (pct: number) => (pool > 0 ? `${Math.round((pct / pool) * 100)} %` : "—");
  const steps: { icon: "videos" | "stats" | "money"; title: string; text: string }[] = [
    { icon: "videos", title: "Publica tu vídeo", text: "Entras en la campaña, publicas tu vídeo en TikTok y pegas el enlace. Cobras tu precio acordado (menos la comisión de Ritmya) igual, ganes o no." },
    { icon: "stats", title: "Compites contigo mismo", text: "Al terminar la campaña miramos las views de tu vídeo y las comparamos con tus views medias. Gana quien más supere su propia media, no quien tenga más seguidores." },
    { icon: "money", title: "Premio para los 3 mejores", text: `El premio de cada campaña se reparte así: el 1.º se lleva el ${share(c.prize_first_pct)}, el 2.º el ${share(c.prize_second_pct)} y el 3.º el ${share(c.prize_third_pct)}. En la ficha de cada campaña ves cuántos euros son y en qué puesto vas.` },
  ];
  return (
    <>
      <Banner icon="money" title="Cómo funciona el" highlight="ranking" subtitle="Cada campaña tiene un premio para los mejores creadores." />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {steps.map((st, i) => (
          <Panel key={st.title}>
            <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg bg-brand/15 text-brand"><Icon name={st.icon} size={18} /></span>
            <SectionTitle>{`${i + 1}. ${st.title}`}</SectionTitle>
            <p className="text-sm text-foreground/80">{st.text}</p>
          </Panel>
        ))}
      </div>
      <Panel className="mt-6">
        <SectionTitle icon="help">Un ejemplo</SectionTitle>
        <p className="text-sm text-foreground/80">Si normalmente haces 10.000 views y tu vídeo de la campaña llega a 30.000, has hecho 3 veces tu media. Si otro creador con 100.000 de media llega a 150.000, ha hecho 1,5 veces la suya: vas por delante de él.</p>
        <p className="mt-3 text-sm text-foreground/80">El premio llega a tu saldo de Mi dinero al cerrar la campaña. Si dos vídeos empatan, va antes el que se publicó primero.</p>
        <Link href="/app/creador/campanas" className="btn-primary mt-4 inline-flex text-sm">Ver campañas</Link>
      </Panel>
    </>
  );
}
