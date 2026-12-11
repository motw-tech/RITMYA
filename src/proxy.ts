import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { safeNext } from "@/lib/safe-next";

/** Rutas de /app que se ven sin sesión (la de cuenta suspendida se muestra después de cerrarla). */
const PUBLIC_APP = ["/app/suspendido", "/app/legal"];

/**
 * Rutas sin sesión de usuario (#340): notificaciones de las pasarelas, Vercel Cron, informes de CSP y el push de los
 * avisos (lo llama la base de datos). No necesitan refrescar la sesión; también se excluyen en el matcher.
 */
const NO_SESSION = ["/api/pagos/", "/api/cron/", "/api/csp-report", "/api/push/avisos"];
export const skipsSession = (pathname: string) => NO_SESSION.some((p) => pathname.startsWith(p));

/**
 * Rutas que leen la sesión en el servidor: el panel, el acceso (/entrar, /registro, /recuperar, /auth/*) y la API.
 * El resto (la web pública) no la lee en el servidor (la cabecera de la web la mira en el navegador, que refresca
 * su propio token), así que ahí no se crea el cliente de Supabase ni se verifica el JWT en cada petición: solo se
 * reenvía con x-vz-path. Excepción: con la vista previa de borradores activa (cookie de Draft Mode) la web sí mira
 * la sesión del admin (canPreviewDrafts), y entonces se refresca como siempre. Las cabeceras de seguridad (CSP,
 * HSTS…) las pone next.config.ts, no el proxy.
 */
const SESSION_PREFIXES = ["/app", "/entrar", "/registro", "/recuperar", "/auth", "/api"];
const DRAFT_MODE_COOKIE = "__prerender_bypass";
export const needsSession = (pathname: string, draftMode = false) => draftMode || SESSION_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/**
 * Refresca la sesión de Supabase en cada petición a una ruta que la lee (needsSession) y protege /app.
 * La autorización fina por rol se hace en los layouts de cada área.
 * Además: guarda la ruta pedida en la cabecera x-vz-path (para volver a ella y para la auditoría)
 * y, en modo "ver como", corta cualquier envío POST al panel observado (también los que llegan sin JavaScript).
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (skipsSession(pathname)) return NextResponse.next();
  const path = `${pathname}${search}`;
  // Solo /app y sus subrutas (no /apple-icon ni otras rutas que empiezan por "/app").
  const isApp = pathname === "/app" || pathname.startsWith("/app/");

  const forward = () => {
    const h = new Headers(request.headers);
    h.set("x-vz-path", path.slice(0, 512));
    return NextResponse.next({ request: { headers: h } });
  };
  if (!needsSession(pathname, request.cookies.has(DRAFT_MODE_COOKIE))) return forward();
  let response = forward();

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = forward();
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims verifica el JWT (en local con claves asimétricas; si no, contra Auth) y refresca la sesión si caducó.
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;

  const redirectTo = (target: string) => {
    const res = NextResponse.redirect(new URL(target, request.url), 303);
    // Conserva las cookies de sesión refrescadas en esta misma petición.
    response.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  if (!signedIn && isApp && !PUBLIC_APP.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/entrar";
    url.search = "";
    url.searchParams.set("next", safeNext(path));
    return NextResponse.redirect(url);
  }

  // Quien ya tiene sesión y abre /entrar o /registro vuelve al panel: lo deciden esas páginas con getUser
  // (aquí el JWT puede seguir siendo válido aunque la sesión se haya cerrado, y eso provocaría un bucle).

  // Modo vista: el panel observado es de solo lectura. Las acciones con JavaScript (cabecera next-action)
  // las corta requireSession con un aviso; aquí se corta cualquier otro envío (formularios sin JavaScript, PUT…).
  if (
    signedIn &&
    request.method !== "GET" &&
    request.method !== "HEAD" &&
    request.cookies.has("vz_view_as") &&
    isApp &&
    !pathname.startsWith("/app/admin") &&
    !request.headers.has("next-action")
  ) {
    const back = safeNext(path);
    return redirectTo(`${back}${back.includes("?") ? "&" : "?"}solo-lectura=1`);
  }

  return response;
}

export const config = {
  // /app y todo lo que cuelga de él pasan SIEMPRE por el proxy, también las rutas que acaban en .png, .svg…: Next las
  // resuelve contra páginas dinámicas (/app/artista/campanas/x.png → [id]) y por ahí podría colarse un formulario sin
  // JavaScript en modo vista. La exclusión por extensión es solo para los estáticos del resto del sitio.
  matcher: ["/app", "/app/:path*","/((?!_next/static|_next/image|favicon.ico|api/pagos/|api/cron/|api/csp-report|api/push/avisos|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|mp4|webm)$).*)"],
};
