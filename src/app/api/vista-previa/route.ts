import { draftMode } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { adminMfaStatus, getSession } from "@/lib/auth";
import { safePreviewPath } from "@/lib/preview-path";

/**
 * Vista previa de borradores del editor (Draft Mode). Solo admins activos y con la verificación en dos pasos al día
 * (la misma comprobación que el resto del admin, #359).
 * /api/vista-previa?ruta=/#creadores → activa la vista previa y lleva a esa ruta de la web.
 * /api/vista-previa?salir=1 → la desactiva y lleva a la portada; con &ruta=/precios, a esa ruta (p. ej. «Ver publicado»).
 */
export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const draft = await draftMode();
  if (url.searchParams.get("salir")) {
    draft.disable();
    return NextResponse.redirect(new URL(safePreviewPath(url.searchParams.get("ruta")), url));
  }
  const s = await getSession();
  if (!s || s.profile.role !== "admin" || s.profile.status !== "active" || s.viewingAs || !(await adminMfaStatus()).ok) {
    return new NextResponse("Solo los administradores pueden ver la vista previa.", { status: 403 });
  }
  draft.enable();
  return NextResponse.redirect(new URL(safePreviewPath(url.searchParams.get("ruta")), url));
}
