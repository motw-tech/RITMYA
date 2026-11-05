import { NextResponse, type NextRequest } from "next/server";
import { parseRedsysNotification, redsysConfig, redsysEvent } from "@/lib/payments/redsys";
import { completePayment, recordPaymentEvent } from "@/lib/payments/complete";
import { reportError } from "@/lib/db";

/**
 * Notificación online de Redsys (DS_MERCHANT_MERCHANTURL): POST application/x-www-form-urlencoded con
 * Ds_SignatureVersion, Ds_MerchantParameters y Ds_Signature. Solo se acepta con la firma correcta. Las devoluciones
 * (tipo 3) no son pagos: se registran como incidencia y se avisa al equipo (#309).
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cfg = redsysConfig();
  if (!cfg) return new NextResponse("Redsys no configurado", { status: 404 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return new NextResponse("Petición no válida", { status: 400 });
  }
  const n = parseRedsysNotification(cfg, {
    Ds_SignatureVersion: form.get("Ds_SignatureVersion")?.toString() ?? null,
    Ds_MerchantParameters: form.get("Ds_MerchantParameters")?.toString() ?? null,
    Ds_Signature: form.get("Ds_Signature")?.toString() ?? null,
  });
  if (!n) {
    reportError("pago redsys: firma no válida", new Error("firma"), { ip: req.headers.get("x-forwarded-for") });
    return new NextResponse("Firma no válida", { status: 400 });
  }
  const event = redsysEvent(n);
  // Solo se abona una autorización normal (tipo 0). Cualquier otra operación del TPV sobre el mismo pedido
  // (preautorización, anulación, confirmación hecha a mano en el panel de Redsys…) no es un pago: se registra y ya.
  const type = String(n.raw.Ds_TransactionType ?? n.raw.DS_TRANSACTIONTYPE ?? "0").trim();
  if (!event && type !== "0") {
    reportError("pago redsys: tipo de operación no esperado", new Error(`tipo ${type}`), { order: n.orderRef });
    return new NextResponse("OK", { status: 200 });
  }
  const r = event ? await recordPaymentEvent("redsys", event) : await completePayment("redsys", n);
  return r.retry ? new NextResponse("Error", { status: 500 }) : new NextResponse("OK", { status: 200 });
}
