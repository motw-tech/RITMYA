import { NextResponse, type NextRequest } from "next/server";
import { cronAuthorized, runJob } from "@/lib/cron/run";
import { CRON_JOBS } from "@/lib/cron/jobs";

/**
 * Tareas programadas (#222): /api/cron/views | publicaciones | limpieza | bonus | plazos | conciliacion | captacion | cifras.
 * Las llama Vercel Cron (vercel.json) con `Authorization: Bearer <CRON_SECRET>`; sin el secreto, 401.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const { job } = await params;
  if (!cronAuthorized(req.headers.get("authorization"))) {
    // Queda en el registro de errores (LOG-1): un secreto mal copiado en pg_cron o en Vercel se ve el mismo día.
    console.warn(`[cron] 401 en /api/cron/${job.slice(0, 40)}${req.headers.get("authorization") ? " (secreto incorrecto)" : " (sin cabecera)"}`);
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const fn = Object.hasOwn(CRON_JOBS, job) ? CRON_JOBS[job] : undefined;
  if (!fn) return NextResponse.json({ error: "Tarea desconocida" }, { status: 404 });
  const r = await runJob(job, fn);
  return NextResponse.json({ job, ...r }, { status: r.ok ? 200 : 500 });
}
