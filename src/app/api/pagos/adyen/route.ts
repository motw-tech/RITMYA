import { NextResponse, type NextRequest } from "next/server";
import { adyenBasicAuthOk, adyenConfig, parseAdyenWebhook } from "@/lib/payments/adyen";
import { completePayment } from "@/lib/payments/complete";
import { reportError } from "@/lib/db";

/**
 * Webhook estándar de Adyen (Customer Area → Developers → Webhooks, formato JSON, con HMAC y Basic Auth).
 * Cada elemento se verifica con su firma HMAC; Adyen espera la respuesta «[accepted]».
 */
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cfg = adyenConfig();
  if (!cfg) return new NextResponse("Adyen no configurado", { status: 404 });
  if (!adyenBasicAuthOk(cfg, req.headers.get("authorization"))) return new NextResponse("No autorizado", { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new NextResponse("Petición no válida", { status: 400 });
  }
  const { payments, invalid } = parseAdyenWebhook(cfg, body);
  if (invalid) reportError("pago adyen: elementos con firma no válida", new Error("hmac"), { invalid });
  let retry = false;
  for (const p of payments) {
    const r = await completePayment("adyen", p);
    retry ||= r.retry;
  }
  return retry ? new NextResponse("Error", { status: 500 }) : new NextResponse("[accepted]", { status: 200 });
}
