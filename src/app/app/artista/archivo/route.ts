import { NextResponse, type NextRequest } from "next/server";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logActivity } from "@/lib/db";
import { isSafeFilePath, memberCan } from "@/lib/campaign-rules";
import { INVOICE_PDF_COLUMNS, invoicePdfResponse, isGeneratedInvoice } from "@/lib/invoice-download";

/**
 * Abre un archivo privado de la organización: el vídeo subido por un creador a una de sus campañas o una factura
 * de Ritmya (la subida, firmada; la generada por la plataforma, dibujada al momento). Recibe ids (nunca rutas) y firma la ruta guardada solo si está dentro de la carpeta que le toca:
 * `<creator_id>/videos/` para vídeos y `orgs/<org_id>/` para facturas (#131). Es un GET normal, así que funciona
 * con un enlace (sin ventanas emergentes bloqueadas, #141) y también en modo vista, donde queda registrado (#140).
 */
const UUID = /^[0-9a-f-]{36}$/i;

function deny(status: number, text: string) {
  return new NextResponse(`<!doctype html><meta charset="utf-8"><title>Ritmya</title><body style="font-family:system-ui;background:#0c0c0e;color:#fff;padding:40px"><p>${text}</p><p><a style="color:#ff5a36" href="/app/artista">Volver al panel</a></p></body>`, { status, headers: { "content-type": "text/html; charset=utf-8" } });
}

export async function GET(req: NextRequest) {
  const s = await requireRole("artist");
  const videoId = req.nextUrl.searchParams.get("video");
  const invoiceId = req.nextUrl.searchParams.get("factura");
  // Bloque 6b: borrador de una colaboración directa (collab_steps), en la misma carpeta que los vídeos del creador.
  const stepId = req.nextUrl.searchParams.get("paso");
  const admin = createAdminClient();
  let orgId: string | null = null;
  let path: string | null = null;
  let kind: "video" | "invoice";

  if (videoId && UUID.test(videoId)) {
    kind = "video";
    const { data: v } = await admin.from("campaign_videos").select("campaign_id, creator_id, file_path").eq("id", videoId).maybeSingle();
    const { data: c } = v ? await admin.from("campaigns").select("org_id").eq("id", v.campaign_id).maybeSingle() : { data: null };
    if (!v?.file_path || !c) return deny(404, "Archivo no encontrado.");
    if (!isSafeFilePath(v.file_path, `${v.creator_id}/videos/`)) return deny(403, "Sin permiso.");
    orgId = c.org_id;
    path = v.file_path;
  } else if (stepId && UUID.test(stepId)) {
    kind = "video";
    const { data: st } = await admin.from("collab_steps").select("campaign_id, creator_id, file_path").eq("id", stepId).maybeSingle();
    const { data: c } = st ? await admin.from("campaigns").select("org_id").eq("id", st.campaign_id).maybeSingle() : { data: null };
    if (!st?.file_path || !c) return deny(404, "Archivo no encontrado.");
    if (!isSafeFilePath(st.file_path, `${st.creator_id}/videos/`)) return deny(403, "Sin permiso.");
    orgId = c.org_id;
    path = st.file_path;
  } else if (invoiceId && UUID.test(invoiceId)) {
    kind = "invoice";
    const { data: i } = await admin.from("org_invoices").select(`org_id, file_path, ${INVOICE_PDF_COLUMNS}`).eq("id", invoiceId).maybeSingle();
    if (!i) return deny(404, "Factura no encontrada.");
    // Factura generada por la plataforma (sin archivo): el PDF se dibuja al momento, con la misma comprobación de equipo.
    if (isGeneratedInvoice(i)) {
      const { data: m } = await admin.from("organization_members").select("id").eq("user_id", s.userId).eq("org_id", i.org_id).eq("status", "active").maybeSingle();
      if (!m) return deny(403, "Sin permiso.");
      const r = await invoicePdfResponse(i);
      if (!r.ok) return deny(409, "No se ha podido generar el PDF de esta factura. Escríbenos y te la enviamos.");
      await logActivity(s.viewingAs?.adminId ?? s.userId, "org.file_access", "org_invoice", invoiceId, { org_id: i.org_id, as: s.viewingAs ? s.userId : undefined });
      return r.response;
    }
    if (!i.file_path) return deny(404, "Factura no encontrada.");
    if (!isSafeFilePath(i.file_path, `orgs/${i.org_id}/`)) return deny(403, "Sin permiso.");
    orgId = i.org_id;
    path = i.file_path;
  } else {
    return deny(400, "Enlace no válido.");
  }

  // Pertenencia activa (leer sus archivos se permite aunque la organización esté pausada).
  const { data: m } = await admin.from("organization_members").select("id, role, can_review_videos").eq("user_id", s.userId).eq("org_id", orgId).eq("status", "active").maybeSingle();
  if (!m) return deny(403, "Sin permiso.");
  // Vídeos y borradores: solo el propietario y quien tiene el permiso de vídeos (B10 de la auditoría del 21/12/2026).
  if (kind === "video" && !memberCan(m, "videos")) return deny(403, "Para ver los vídeos necesitas el permiso de vídeos. Pídeselo al propietario de la organización.");
  // Vídeos: 60 min (si no, un vídeo largo deja de cargar a mitad); facturas: 5 min (#auditoría I5).
  const { data } = await admin.storage.from("privado").createSignedUrl(path, kind === "video" ? 3600 : 300);
  if (!data?.signedUrl) return deny(404, "No se pudo abrir el archivo. Inténtalo de nuevo en un momento.");
  await logActivity(s.viewingAs?.adminId ?? s.userId, "org.file_access", kind === "video" ? (stepId && !videoId ? "collab_step" : "campaign_video") : "org_invoice", (videoId ?? stepId ?? invoiceId) as string, { org_id: orgId, as: s.viewingAs ? s.userId : undefined });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "no-store" } });
}
