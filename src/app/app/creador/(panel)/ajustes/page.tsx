import { Card, PageTitle } from "@/components/app/ui";
import { requireRole } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";

export default async function CreatorSettings() {
  const s = await requireRole("creator");
  return (
    <>
      <PageTitle title="Ajustes" />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Cuenta">
          <p className="text-sm text-muted">Email: {s.email}</p>
          <p className="help">Para cambiar el email o la contraseña, escríbenos a hola@viralizamos.es (próximamente desde aquí).</p>
          <form action={signOut} className="mt-4">
            <button className="btn-secondary">Cerrar sesión</button>
          </form>
        </Card>
        <Card title="Tus datos">
          <p className="text-sm text-muted">Puedes pedir una copia o el borrado de tus datos escribiendo a hola@viralizamos.es. Lo hacemos en menos de 30 días.</p>
        </Card>
      </div>
    </>
  );
}
