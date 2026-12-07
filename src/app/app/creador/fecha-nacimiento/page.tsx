import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAccountAuth, requireRole } from "@/lib/auth";
import { getMyCreator } from "@/lib/creators";
import { getAuthContent, getAuthVideos, getHeroVideos, getTheme } from "@/lib/config";
import { createClient } from "@/lib/supabase/server";
import { deletionMoney } from "@/lib/bonus";
import { formatMoney } from "@/lib/pricing";
import { AuthShell } from "@/app/(auth)/AuthShell";
import { DangerZone } from "../(panel)/cuenta/AccountForms";
import { BirthDateForm } from "./BirthDateForm";

export const metadata: Metadata = { title: "Tu fecha de nacimiento" };

/** Correo de soporte: sin acceso al panel no puede usar Ayuda. */
const SUPPORT_EMAIL = "hola@ritmya.com";

/**
 * Fecha de nacimiento pendiente (C3 de la auditoría de Joan, 06/12/2026): los creadores dados de alta antes del
 * 13/11/2026, por el admin o con una cuenta antigua no la tienen, y sin ella no se comprueba que tengan 18 años. Se pide
 * al entrar al panel, una vez, con el mismo fondo que el acceso.
 * Quien no puede poner una fecha de +18 no entra al panel (L-C2): aquí puede escribir a soporte (lo que ya ganó, dudas)
 * y borrar su cuenta (derecho de supresión), con la misma baja que Cuenta.
 */
export default async function BirthDatePage() {
  const s = await requireRole("creator");
  const bundle = await getMyCreator(s.userId);
  if (!bundle || bundle.creator.review_status === "incomplete") redirect("/app/creador/onboarding");
  if (s.viewingAs || bundle.creator.birth_date) redirect("/app/creador");
  const supabase = await createClient();
  const [authVideos, heroVideos, theme, auth, access, { data: money, error: moneyError }] = await Promise.all([
    getAuthVideos(),
    getHeroVideos(),
    getTheme(),
    getAuthContent(),
    getAccountAuth(s),
    supabase.rpc("creator_money_summary", { p_creator: s.userId }),
  ]);
  const videos = authVideos.length ? authVideos : heroVideos;
  // Sin el saldo no se ofrece la baja (habría que confirmarlo): solo el contacto, como en Cuenta.
  const dm = moneyError ? null : deletionMoney((money ?? {}) as Parameters<typeof deletionMoney>[0]);
  const openPayout = Number((money as { open_payouts?: number } | null)?.open_payouts ?? 0) > 0;
  return (
    <AuthShell videos={videos} logo={{ src: theme.logo_url, height: theme.logo_height, name: theme.site_name }} ageNote={auth.age_note} motion={false}>
      <div className="w-full max-w-md">
        <div className="vz-auth-card rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-8">
          <h1 className="font-display text-2xl font-extrabold uppercase tracking-tight">Tu fecha de nacimiento</h1>
          <p className="mt-2 text-sm text-white/70">Ritmya es solo para mayores de 18 años. Para seguir, dinos cuándo naciste: lo pedimos una vez y no lo ven los artistas.</p>
          <BirthDateForm />
          <p className="mt-5 border-t border-white/10 pt-4 text-xs text-white/70">
            ¿Dudas o dinero pendiente de cobrar? Escríbenos a{" "}
            <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-white underline underline-offset-4">{SUPPORT_EMAIL}</a>.
          </p>
        </div>
        <div className="mt-6 rounded-2xl bg-surface p-4 text-foreground">
          {dm ? (
            <DangerZone
              hasPassword={access.hasPassword}
              balance={dm.balanceCents > 0 ? { cents: dm.balanceCents, label: formatMoney(dm.balanceCents), available: formatMoney(dm.availableCents), pending: formatMoney(dm.pendingCents) } : null}
              confirmCents={dm.confirmCents}
              awaiting={dm.awaitingCents ? formatMoney(dm.awaitingCents) : null}
              lostBonus={dm.lostBonusCents ? formatMoney(dm.lostBonusCents) : null}
              openPayout={openPayout}
            />
          ) : (
            <p className="text-xs text-subtle">Para borrar tu cuenta, escríbenos a {SUPPORT_EMAIL}.</p>
          )}
        </div>
      </div>
    </AuthShell>
  );
}
