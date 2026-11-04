import type { Instrumentation } from "next";

/**
 * Arranque del servidor y registro de errores (#220, #221).
 * - register(): valida las variables de entorno al arrancar; si falta una obligatoria, falla con un mensaje claro.
 * - onRequestError(): cualquier error de servidor (páginas, server actions, rutas) queda en los logs con su
 *   digest, ruta y tipo, para buscarlo en Vercel (o en el log drain/Sentry que se conecte después).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { serverEnv } = await import("@/lib/env");
    serverEnv();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const message = err instanceof Error ? err.message : String(err);
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  console.error("[viralizamos] error de servidor", JSON.stringify({ digest, message, method: request.method, path: request.path, route: context.routePath, type: context.routeType }));
};
