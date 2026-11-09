import "server-only";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRecipients, sendEmail, simpleMail } from "@/lib/email";
import { siteUrl } from "@/lib/env";
import { formatMoney } from "@/lib/pricing";
import { reportError, toJson } from "@/lib/db";
import { notifyOrg } from "@/lib/notify";
import { deliverableEmail } from "@/lib/notify-text";
import { PROVIDER_LABEL, type PaymentEvent, type PaymentNotification, type ProviderId } from "@/lib/payments/types";

/** Errores de negocio de complete_payment_order (hint de la excepción) que hay que revisar a mano (#309). */
const BUSINESS_ERRORS = ["amount_mismatch", "not_found", "bad_provider"] as const;
type IncidentKind = (typeof BUSINESS_ERRORS)[number] | PaymentEvent["kind"] | "other";

const INCIDENT_LABEL: Record<IncidentKind, string> = {
  amount_mismatch: "Pago con un importe distinto del pedido",
  not_found: "Pago de un pedido que no existe",
  bad_provider: "Pago de un pedido de otra pasarela",
  refund: "Devolución",
  chargeback: "Contracargo",
  cancellation: "Cancelación",
  favorable: "Aviso a favor (devolución fallida o contracargo revertido)",
  other: "Pago que no se ha podido aplicar (error no previsto)",
};

/**
 * Aplica una notificación de pago ya verificada (firma correcta): complete_payment_order registra el ingreso y su
 * comisión de servicio en una transacción, idempotente por pedido. `retry` = error transitorio (la pasarela debe
 * reintentar). Los errores de negocio (pedido desconocido, importe distinto) no se reintentan, pero quedan como
 * incidencia (pedido con el error, Admin → Cobros y conciliación) y se avisa a ADMIN_EMAILS una vez (#309).
 */
export async function completePayment(provider: ProviderId, n: PaymentNotification): Promise<{ ok: boolean; retry: boolean; status?: string }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("complete_payment_order", {
    p_order_ref: n.orderRef,
    p_provider: provider,
    p_ok: n.ok,
    p_amount_cents: n.amountCents,
    p_provider_ref: n.providerRef,
    p_error: n.error,
    p_raw: toJson(n.raw),
  });
  if (error) {
    reportError(`pago ${provider}: complete_payment_order`, error, { order: n.orderRef });
    if (error.code !== "P0001") return { ok: false, retry: true };
    // Un error de negocio no previsto (otra excepción de la función) tampoco se pierde: queda como incidencia «other»
    // para revisarlo a mano, con el aviso al equipo, igual que los conocidos.
    const kind: IncidentKind = BUSINESS_ERRORS.find((k) => k === error.hint) ?? "other";
    const r = await recordIncident(provider, {
      kind,
      orderRef: n.orderRef,
      providerRef: n.providerRef,
      eventCode: "AUTHORISATION",
      success: n.ok,
      amountCents: n.amountCents,
      detail: error.message,
      raw: n.raw,
    });
    // Si no se pudo ni registrar la incidencia, que la pasarela lo reintente: no se pierde el aviso.
    return { ok: false, retry: !r.ok };
  }
  const r = data as { status: string; duplicate: boolean; org_id: string; amount_cents?: number; fee_cents?: number };
  if (r.status === "paid" && !r.duplicate) {
    // Los avisos, después de responder a la pasarela: así el webhook no espera a los correos (y no se reintenta por lentitud).
    after(() => notifyPaidTopUp(r.org_id, r.amount_cents ?? 0, r.fee_cents ?? 0));
  }
  return { ok: true, retry: false, status: r.status };
}

/**
 * Avisos de una recarga pagada: notificación en el panel y correo al equipo (como un ingreso a mano) y, si la
 * organización está pausada, aviso a Ritmya para que decida si reactivarla (no se reactiva sola).
 */
async function notifyPaidTopUp(orgId: string, amountCents: number, feeCents: number) {
  const admin = createAdminClient();
  const amount = formatMoney(amountCents);
  const net = formatMoney(amountCents - feeCents);
  const href = `/app/artista/dinero?org=${orgId}`;
  await notifyOrg(orgId, `Recarga recibida: ${amount}`, `Hemos recibido vuestro pago de ${amount}. Tras el servicio de Ritmya (${formatMoney(feeCents)}), tenéis ${net} más de saldo para vuestras campañas.`, href, { kind: "deposit", email: false });
  const [{ data: members, error: mErr }, { data: org, error: oErr }] = await Promise.all([
    admin.from("organization_members").select("email").eq("org_id", orgId).eq("status", "active"),
    admin.from("organizations").select("name, status").eq("id", orgId).maybeSingle(),
  ]);
  if (mErr) reportError("recarga: equipo", mErr, { orgId });
  if (oErr) reportError("recarga: organización", oErr, { orgId });
  for (const m of members ?? []) {
    const to = deliverableEmail(m.email);
    if (!to) continue;
    await sendEmail(
      simpleMail(to, "Recarga recibida", `Hemos recibido tu pago de ${amount}. Tras el servicio de Ritmya (${formatMoney(feeCents)}), ya tienes ${net} más de saldo para tus campañas.`, {
        label: "Ver mi saldo",
        href: `${siteUrl()}${href}`,
      }),
      { org_id: orgId },
    );
  }
  if (org?.status === "paused") {
    const text = `${org.name} ha recargado ${amount} (${net} de saldo tras el servicio) y su organización está en pausa. No se ha reactivado: revisa su ficha y reactívala si procede.`;
    for (const to of await adminRecipients()) await sendEmail(simpleMail(to, `Recarga de una organización en pausa: ${org.name}`, text, { label: "Ver la organización", href: `${siteUrl()}/app/admin/artistas/${orgId}` }));
  }
}

/**
 * Devolución, contracargo o cancelación de la pasarela (#309). No se toca el saldo automáticamente: se registra la
 * incidencia (una vez aunque la pasarela repita el aviso) y se avisa al equipo para que lo revise.
 */
export async function recordPaymentEvent(provider: ProviderId, e: PaymentEvent): Promise<{ ok: boolean; retry: boolean }> {
  const r = await recordIncident(provider, e);
  return { ok: r.ok, retry: !r.ok };
}

async function recordIncident(provider: ProviderId, e: Omit<PaymentEvent, "kind"> & { kind: IncidentKind }): Promise<{ ok: boolean }> {
  const { data, error } = await createAdminClient().rpc("record_payment_incident", {
    p_provider: provider,
    p_kind: e.kind,
    p_order_ref: e.orderRef ?? "",
    p_provider_ref: e.providerRef ?? "",
    p_event_code: e.eventCode,
    p_success: e.success,
    p_amount_cents: e.amountCents,
    p_detail: e.detail ?? "",
    p_raw: toJson(e.raw),
  });
  if (error) {
    reportError(`pago ${provider}: registrar incidencia`, error, { order: e.orderRef, kind: e.kind });
    return { ok: false };
  }
  const r = data as { first: boolean; order_status?: string | null };
  if (r.first) {
    const what = INCIDENT_LABEL[e.kind];
    const amount = e.amountCents != null ? ` de ${formatMoney(e.amountCents)}` : "";
    const text = `${PROVIDER_LABEL[provider]} ha notificado: ${what}${amount} (pedido ${e.orderRef || "desconocido"}${e.providerRef ? `, referencia ${e.providerRef}` : ""}). ${e.detail ?? ""} ${e.kind === "favorable" ? "El dinero vuelve a Ritmya: si ya se había descontado del saldo de la organización, devuélveselo con un ajuste" : "El saldo de la organización no se ha cambiado: revísalo"} y márcalo como resuelto en Admin → Cobros.`;
    for (const to of await adminRecipients()) await sendEmail(simpleMail(to, `Pasarela: ${what.toLowerCase()}`, text, { label: "Ir a Cobros", href: `${siteUrl()}/app/admin/dinero` }));
  }
  return { ok: true };
}
