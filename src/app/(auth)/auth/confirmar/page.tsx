export default async function ConfirmarPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  const { email } = await searchParams;
  return (
    <div className="card">
      <h1 className="text-2xl font-bold">Revisa tu correo</h1>
      <p className="mt-2 text-sm text-muted">
        Te hemos enviado un enlace de confirmación{email ? ` a ${email}` : ""}. Ábrelo para activar tu cuenta y continuar.
      </p>
      <p className="mt-4 text-xs text-muted">Si no lo ves, mira en spam o promociones.</p>
    </div>
  );
}
