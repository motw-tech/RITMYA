import { draftMode } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";

/**
 * Vista previa de borradores del editor (Draft Mode). Solo admins.
 * /api/vista-previa?ruta=/#creadores → activa la vista previa y lleva a esa ruta de la web.
 * /api/vista-previa?salir=1 → la desactiva.
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const draft = await draftMode();
  if (url.searchParams.get("salir")) {
    draft.disable();
    return NextResponse.redirect(new URL("/", url));
  }
  const s = await getSession();
  if (!s || s.profile.role !== "admin" || s.viewingAs) return new NextResponse("Solo los administradores pueden ver la vista previa.", { status: 403 });
  const ruta = url.searchParams.get("ruta") || "/";
  // Solo rutas internas de la web pública (nunca otro dominio ni los paneles).
  const safe = /^\/(?!\/)[\w\-./#?=&%]*$/.test(ruta) && !ruta.startsWith("/app") ? ruta : "/";
  draft.enable();
  return NextResponse.redirect(new URL(safe, url));
}
