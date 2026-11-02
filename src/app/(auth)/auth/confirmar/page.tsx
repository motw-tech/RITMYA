export default async function ConfirmarPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams;
  return (
    <div className="vz-auth-card w-full max-w-sm rounded-2xl border border-white/10 bg-[#141416]/95 p-6 text-white shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur sm:p-7">
      <h1 className="text-2xl font-bold">Revisa tu correo</h1>
      <p className="mt-2 text-sm text-white/70">
        Te hemos enviado un enlace de confirmación{email ? ` a ${email}` : ""}. Ábrelo para activar tu cuenta y continuar.
      </p>
      <p className="mt-4 text-xs text-white/50">Si no lo ves, mira en spam o promociones.</p>
    </div>
  );
}
