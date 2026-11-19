import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { pushOrgNotification } from "@/lib/push/send";

/**
 * Push de cada aviso nuevo del panel de la organización. Lo llama la base de datos (trigger org_notifications_push, por
 * pg_net) con `Authorization: Bearer <PUSH_WEBHOOK_SECRET>` y el id del aviso; el texto y los destinatarios se leen
 * aquí, así que la llamada no puede inventar ni el mensaje ni a quién va. Sin el secreto, 401.
 */
export const dynamic = "force-dynamic";

function authorized(authorization: string | null): boolean {
  const secret = process.env.PUSH_WEBHOOK_SECRET?.trim();
  if (!secret || !authorization) return false;
  const a = Buffer.from(authorization);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

const Body = z.object({ id: z.string().uuid() });

export async function POST(req: NextRequest) {
  if (!authorized(req.headers.get("authorization"))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Falta el id del aviso" }, { status: 400 });
  const r = await pushOrgNotification(parsed.data.id);
  return NextResponse.json(r, { status: r.found ? 200 : 404 });
}
