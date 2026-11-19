import { NextResponse, type NextRequest } from "next/server";
import { APP_PREVIEW_COOKIE } from "@/lib/in-app";

/**
 * Solo en desarrollo: ver el panel del creador con el diseño de la app (como si se abriera desde el iPhone).
 * /api/dev/app-preview?on=1 lo activa y ?on=0 lo quita; vuelve a /app/creador. En producción no existe (404).
 */
export function GET(req: NextRequest) {
  if (process.env.NODE_ENV === "production") return new NextResponse(null, { status: 404 });
  const on = req.nextUrl.searchParams.get("on") !== "0";
  const res = NextResponse.redirect(new URL("/app/creador", req.url));
  if (on) res.cookies.set(APP_PREVIEW_COOKIE, "1", { path: "/", sameSite: "lax", httpOnly: true });
  else res.cookies.delete(APP_PREVIEW_COOKIE);
  return res;
}
