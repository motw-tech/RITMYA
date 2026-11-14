import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { permissionError } from "@/lib/admin-permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/db";
import { isSafeFilePath } from "@/lib/campaign-rules";
import { INVOICE_PDF_COLUMNS, invoicePdfResponse } from "@/lib/invoice-download";

/**
 * PDF de una factura a una organización, para el admin: la generada por la plataforma se dibuja al momento a partir
 * de la fila (src/lib/invoice-pdf.ts); la subida a mano se abre con una URL firmada de 5 minutos. Queda registrado.
 */
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f-]{36}$/i;

function fail(status: number, text: string) {
  return new NextResponse(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export async function GET(req: NextRequest) {
  const s = await requireRole("admin");
  // Facturas con datos fiscales: el mismo permiso que la exportación contable (auditoría 14/11/2026).
  if (permissionError(s.profile, "money.pay") && permissionError(s.profile, "money.adjust")) return fail(403, "Sin permiso: descargar facturas exige «Pagar cobros» o «Mover dinero».");
  const id = req.nextUrl.searchParams.get("id");
  if (!id || !UUID.test(id)) return fail(400, "Enlace no válido.");
  const admin = createAdminClient();
  const { data: i, error } = await admin.from("org_invoices").select(`org_id, file_path, ${INVOICE_PDF_COLUMNS}`).eq("id", id).maybeSingle();
  if (error) return fail(500, "No se ha podido leer la factura.");
  if (!i) return fail(404, "Factura no encontrada.");
  await logActivity(s.userId, "org.invoice_pdf", "org_invoice", id, { org_id: i.org_id, number: i.number });
  if (i.file_path) {
    if (!isSafeFilePath(i.file_path, `orgs/${i.org_id}/`)) return fail(403, "Sin permiso.");
    const { data } = await admin.storage.from("privado").createSignedUrl(i.file_path, 300);
    if (!data?.signedUrl) return fail(404, "No se pudo abrir el archivo. Inténtalo de nuevo en un momento.");
    return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "no-store" } });
  }
  const r = await invoicePdfResponse(i);
  return r.ok ? r.response : fail(409, r.error);
}
