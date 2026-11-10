import { NextResponse, type NextRequest } from "next/server";
import { unsubscribe } from "@/lib/outreach";
import { siteUrl } from "@/lib/env";

/**
 * Baja de los correos de captación: /api/captacion/baja?t=<token>. GET desde el enlace del pie; POST desde el botón
 * «Cancelar suscripción» de Gmail/Apple Mail (List-Unsubscribe-Post, RFC 8058). Siempre responde con una página
 * sencilla, también si el token no existe (no se confirma nada sobre el contacto).
 */
export const dynamic = "force-dynamic";

function page(ok: boolean) {
  const title = ok ? "Listo: no te volveremos a escribir" : "Este enlace no es válido";
  const text = ok ? "Hemos apuntado tu email en la lista de exclusión. Si algún día quieres ver las campañas, la puerta sigue abierta en ritmya.com." : "El enlace de baja ha caducado o no es correcto. Escríbenos a hola@ritmya.com y lo hacemos a mano.";
  return new NextResponse(
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><meta name="robots" content="noindex"></head><body style="margin:0;background:#fbf8f3;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif"><div style="max-width:520px;margin:0 auto;padding:48px 20px"><p style="font-size:22px;font-weight:800;color:#14213d">ritmy<span style="color:#ff5a36">a</span></p><div style="background:#fff;border:1px solid #e6e1d8;border-radius:14px;padding:26px 24px"><h1 style="margin:0 0 12px;font-size:22px;color:#14213d">${title}</h1><p style="margin:0;font-size:15px;line-height:1.55;color:#2b3347">${text}</p></div><p style="margin:18px 4px 0;font-size:12px;color:#5b6475"><a href="${siteUrl()}" style="color:#5b6475">${siteUrl().replace(/^https?:\/\//, "")}</a></p></div></body></html>`,
    { status: ok ? 200 : 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
  );
}

async function handle(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("t")?.trim() ?? "";
  const ok = token ? await unsubscribe(token) : false;
  return page(ok);
}

export const GET = handle;
export const POST = handle;
