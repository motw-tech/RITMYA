import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { formatDateTimeEs } from "@/lib/dates";
import { isCollabStage, STAGE_NOUN } from "@/lib/collab";
import { tellCollabCreator, tellCollabOrg } from "@/lib/collab-server";

type Tick = { action: string; application_id: string; campaign_id: string; creator_id: string; org_id: string; stage: string; due_at: string };

/**
 * Bloque 6b, cada hora: plazos de las colaboraciones con pasos. collab_deadlines_tick marca en la base de datos (una
 * sola vez cada cosa) los avisos de 4 h, los plazos vencidos y las colaboraciones que se cancelan solas, y aquí se avisa
 * al creador y al artista.
 */
export async function collabDeadlines(): Promise<{ warned: number; expired: number; cancelled: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("collab_deadlines_tick");
  if (error) throw new Error(`collab_deadlines_tick: ${error.message}`);
  const rows = (data ?? []) as Tick[];
  const out = { warned: 0, expired: 0, cancelled: 0 };
  if (!rows.length) return out;
  const ids = [...new Set(rows.map((r) => r.campaign_id))];
  const [{ data: camps }, { data: creators }] = await Promise.all([
    admin.from("campaigns").select("id, name").in("id", ids),
    admin.from("creators").select("user_id, display_name").in("user_id", [...new Set(rows.map((r) => r.creator_id))]),
  ]);
  const nameOf = (id: string) => camps?.find((c) => c.id === id)?.name ?? "la colaboración";
  const whoOf = (id: string) => creators?.find((c) => c.user_id === id)?.display_name || "El creador";

  for (const r of rows) {
    const what = STAGE_NOUN[isCollabStage(r.stage) ? r.stage : "draft"];
    const name = nameOf(r.campaign_id);
    try {
      if (r.action === "warn") {
        out.warned++;
        await tellCollabCreator(r.creator_id, `Te quedan 4 horas · ${name}`, `Tienes hasta el ${formatDateTimeEs(r.due_at)} para enviar ${what} de «${name}». Si se pasa el plazo, el artista puede cancelar la colaboración.`, r.campaign_id);
      } else if (r.action === "expire") {
        out.expired++;
        await tellCollabCreator(r.creator_id, `Se ha pasado el plazo · ${name}`, `No has enviado ${what} de «${name}» a tiempo. Envíalo cuanto antes: el artista decide si te da 24 h más o cancela la colaboración.`, r.campaign_id);
        await tellCollabOrg(r.org_id, `${whoOf(r.creator_id)} no ha enviado ${what} a tiempo · ${name}`, `${whoOf(r.creator_id)} no ha enviado ${what} de «${name}» en su plazo. Puedes darle 24 h más (una vez) o cancelar sin coste; si no decides en 24 h, se cancela sola y el importe vuelve a tu saldo libre.`, r.campaign_id);
      } else if (r.action === "cancel") {
        out.cancelled++;
        await tellCollabCreator(r.creator_id, `Colaboración cancelada · ${name}`, `La colaboración «${name}» se ha cancelado porque no se entregó ${what} a tiempo. Lo que ya estuviera aprobado se mantiene.`, r.campaign_id);
        await tellCollabOrg(r.org_id, `Colaboración cancelada sin coste · ${name}`, `«${name}» se ha cancelado sola: ${whoOf(r.creator_id)} no entregó ${what} y no hubo respuesta en 24 h. El importe reservado vuelve a tu saldo libre.`, r.campaign_id);
      }
    } catch (e) {
      reportError("collabDeadlines: aviso", e, { campaign: r.campaign_id, action: r.action });
    }
  }
  return out;
}
