import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser, getSession } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";

/**
 * Hay sesión pero no se ha podido leer ni crear el perfil (fallo de la base de datos).
 * Página propia, sin requireSession: así no hay bucle de redirecciones /entrar ↔ /app.
 */
export default async function SinPerfilPage() {
  const user = await getAuthUser();
  if (!user) redirect("/entrar");
  if (await getSession()) redirect("/app");
  console.error("[auth] usuario sin perfil recuperable", user.id);
  return (
    <div className="mx-auto max-w-md px-4 py-20">
      <div className="card">
        <h1 className="text-2xl font-bold">No hemos podido cargar tu cuenta</h1>
        <p className="mt-2 text-sm text-muted">Ha habido un problema al leer tus datos. Vuelve a intentarlo en unos minutos; si sigue pasando, escríbenos a hola@viralizamos.es indicando tu email ({user.email}).</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/app" className="btn-primary" prefetch={false}>
            Reintentar
          </Link>
          <form action={signOut}>
            <button className="btn-secondary">Cerrar sesión</button>
          </form>
        </div>
      </div>
    </div>
  );
}
