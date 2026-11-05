import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { clientIp, hitLimit } from "@/lib/rate-limit";
import { parseCspReports } from "@/lib/csp-report";

/**
 * Informes de la Content-Security-Policy (#336): `report-uri` (application/csp-report) y `report-to`
 * (application/reports+json). Se guardan agrupados en csp_reports (directiva, recurso, página y contador) para revisar
 * qué habría que permitir antes de hacer la política obligatoria. Ruta pública: tamaño acotado y límite por IP.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 32_000;
const LIMIT = { max: 60, window: 10 * 60 };

export async function POST(req: NextRequest) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return new NextResponse(null, { status: 413 });
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_BYTES) return new NextResponse(null, { status: 400 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const reports = parseCspReports(body).slice(0, 10);
  if (!reports.length) return new NextResponse(null, { status: 204 });
  const key = `csp:ip:${await clientIp()}`;
  const admin = createAdminClient();
  for (const [i, r] of reports.entries()) {
    // El límite cuenta cada informe, no cada petición (una petición trae hasta 10).
    if (!(await hitLimit(key, LIMIT))) return new NextResponse(null, { status: i === 0 ? 429 : 204 });
    const { error } = await admin.rpc("record_csp_report", { p_directive: r.directive, p_blocked_uri: r.blocked, p_document_path: r.path, p_sample: r.sample ?? "" });
    if (error) {
      reportError("csp-report", error);
      break;
    }
  }
  return new NextResponse(null, { status: 204 });
}
