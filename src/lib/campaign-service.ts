import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { inChunks } from "@/lib/paginate";
import { reportError } from "@/lib/db";

/*
 * % de servicio de cada campaña (auditoría de Joan, 05/12/2026; 20261206110000_servicio_por_campana.sql). Se fija al
 * crearla, así que si Ritmya cambia el % de la organización, sus campañas siguen enseñando las mismas cifras y lo que
 * escribe el artista en ellas se convierte con el mismo %. Es interno: solo se lee con la service role.
 *
 * Usa este % para todo lo que es de una campaña (bolsa, precios, contraofertas, vídeos, informe). El saldo y los
 * ingresos de la organización siguen con el % de la organización.
 */

/** % de varias campañas. La que no tenga fila (no debería pasar) usa `fallback`, el de su organización; si la lectura falla, lanza (L-D3). */
export async function campaignServicePcts(
  campaigns: { id: string; org_id?: string | null }[],
  fallback: (orgId: string | null | undefined) => number | null | undefined,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const ids = [...new Set(campaigns.map((c) => c.id).filter(Boolean))];
  if (ids.length) {
    try {
      const admin = createAdminClient();
      const rows = await inChunks(ids, (chunk) => admin.from("campaign_service").select("campaign_id, service_pct").in("campaign_id", chunk));
      for (const r of rows) out.set(r.campaign_id, Number(r.service_pct));
    } catch (e) {
      reportError("campaignServicePcts", e, { count: ids.length });
      throw e;
    }
  }
  for (const c of campaigns) if (!out.has(c.id)) out.set(c.id, Number(fallback(c.org_id) ?? 0) || 0);
  return out;
}

/**
 * % de una campaña; sin fila, `fallback` (el de su organización, o una función que lo lea). Si la lectura falla, lanza
 * (L-D3): ese % convierte dinero, y volver en silencio al de la organización (que puede haber cambiado) reservaría o
 * enseñaría otra cifra. Quien llama da su error («No se han podido leer los datos…»).
 */
export async function campaignServicePct(campaignId: string, fallback: number | null | undefined | (() => Promise<number>)): Promise<number> {
  const { data, error } = await createAdminClient().from("campaign_service").select("service_pct").eq("campaign_id", campaignId).maybeSingle();
  if (error) {
    reportError("campaignServicePct", error, { campaignId });
    throw new Error("No se ha podido leer el % de servicio de la campaña.");
  }
  if (data) return Number(data.service_pct);
  return typeof fallback === "function" ? fallback() : Number(fallback ?? 0) || 0;
}
