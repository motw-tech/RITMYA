import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportError } from "@/lib/db";
import { apnsConfig, sendToTokens, type ApnsEnvironment, type PushMessage } from "@/lib/push/apns";
import { fcmConfig, sendToFcmTokens } from "@/lib/push/fcm";

export type { PushMessage };

export interface PushResult {
  devices: number;
  sent: number;
  /** Tokens borrados porque ya no valen. */
  removed: number;
  /** Sin APNs (APNS_PRIVATE_KEY / APNS_KEY_ID) ni FCM (FCM_SERVICE_ACCOUNT): no se manda nada. */
  skipped?: boolean;
}

type Device = { token: string; environment: string | null; platform: string };
const other = (e: ApnsEnvironment): ApnsEnvironment => (e === "production" ? "sandbox" : "production");

/** Tokens por consulta al borrar los que ya no valen (van en la URL de PostgREST). */
export const GONE_BATCH = 50;

/** Trozos de `size` elementos, en orden. */
export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, size)) out.push(items.slice(i, i + Math.max(1, size)));
  return out;
}

/**
 * Notificación push a los móviles de estos usuarios (tabla push_devices). iPhone (APNs): primero se prueba el entorno
 * guardado del token (o producción si no se sabe); si APNs dice que el token no es de ese entorno, se prueba el otro y
 * se guarda el que funciona. Android (FCM): un solo entorno. Si falta la configuración de una plataforma, sus
 * dispositivos se saltan. Los tokens que ya no valen se borran. Nunca lanza.
 */
export async function pushToUsers(userIds: string[], msg: PushMessage): Promise<PushResult> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const none: PushResult = { devices: 0, sent: 0, removed: 0 };
  if (!ids.length) return none;
  const cfg = apnsConfig();
  const fcm = fcmConfig();
  if (!cfg && !fcm) return { ...none, skipped: true };
  try {
    const admin = createAdminClient();
    // Por lotes de ids: los envíos a todos los creadores (broadcast.ts) pueden ser miles.
    const devices: Device[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin.from("push_devices").select("token, environment, platform").in("user_id", ids.slice(i, i + 200));
      if (error) throw error;
      devices.push(...((data ?? []) as Device[]));
    }
    if (!devices.length) return none;

    let sent = 0;
    const gone: string[] = [];
    const moved: { token: string; environment: ApnsEnvironment }[] = [];
    const firstEnv = (d: Device): ApnsEnvironment => (d.environment === "sandbox" ? "sandbox" : "production");

    const ios = cfg ? devices.filter((d) => d.platform !== "android") : [];
    const android = fcm ? devices.filter((d) => d.platform === "android") : [];

    if (fcm) {
      const results = await sendToFcmTokens(fcm, android.map((d) => d.token), msg);
      results.forEach((r, i) => {
        if (r.ok) sent++;
        else if ("gone" in r) gone.push(android[i].token);
        else reportError("push: FCM", new Error(r.reason));
      });
    }

    if (cfg) for (const env of ["production", "sandbox"] as const) {
      const group = ios.filter((d) => firstEnv(d) === env);
      const results = await sendToTokens(cfg, env, group.map((d) => d.token), msg);
      const retry: Device[] = [];
      results.forEach((r, i) => {
        const d = group[i];
        if (r.ok) {
          sent++;
          if (d.environment !== env) moved.push({ token: d.token, environment: env });
        } else if ("gone" in r) gone.push(d.token);
        else if ("wrongEnvironment" in r) retry.push(d);
        else reportError("push: APNs", new Error(r.reason), { env });
      });
      const retried = await sendToTokens(cfg, other(env), retry.map((d) => d.token), msg);
      retried.forEach((r, i) => {
        const d = retry[i];
        if (r.ok) {
          sent++;
          moved.push({ token: d.token, environment: other(env) });
        } else if ("gone" in r || "wrongEnvironment" in r) gone.push(d.token);
        else reportError("push: APNs", new Error(r.reason), { env: other(env) });
      });
    }

    // Por lotes (L-A2 del code review final): un token de FCM tiene unos 160 caracteres y, tras cientos de
    // desinstalaciones, una sola consulta pasaba de decenas de KB en la URL (414) y los mismos tokens fallaban siempre.
    for (const batch of chunks(gone, GONE_BATCH)) {
      const { error: dErr } = await admin.from("push_devices").delete().in("token", batch);
      if (dErr) reportError("push: borrar tokens", dErr, { tokens: batch.length });
    }
    for (const m of moved) {
      const { error: uErr } = await admin.from("push_devices").update({ environment: m.environment }).eq("token", m.token);
      if (uErr) reportError("push: entorno del token", uErr);
    }
    return { devices: devices.length, sent, removed: gone.length };
  } catch (e) {
    reportError("pushToUsers", e, { users: ids.length });
    return none;
  }
}

/**
 * Push de un aviso del panel de la organización (org_notifications): a su destinatario si lo tiene y, si es para todo
 * el equipo, a cada miembro activo. Lo llama /api/push/avisos (trigger de la base de datos).
 */
export async function pushOrgNotification(id: string): Promise<PushResult & { found: boolean }> {
  const admin = createAdminClient();
  const { data: n, error } = await admin.from("org_notifications").select("org_id, user_id, title, body, href").eq("id", id).maybeSingle();
  if (error) {
    reportError("push: leer aviso", error, { id });
    return { devices: 0, sent: 0, removed: 0, found: false };
  }
  if (!n) return { devices: 0, sent: 0, removed: 0, found: false };
  let userIds: string[];
  if (n.user_id) userIds = [n.user_id];
  else {
    const { data: members, error: mErr } = await admin.from("organization_members").select("user_id").eq("org_id", n.org_id).eq("status", "active").not("user_id", "is", null);
    if (mErr) {
      reportError("push: miembros del aviso", mErr, { id });
      return { devices: 0, sent: 0, removed: 0, found: true };
    }
    userIds = (members ?? []).map((m) => m.user_id).filter((u): u is string => !!u);
  }
  return { ...(await pushToUsers(userIds, { title: n.title, body: n.body, href: n.href ?? "/app/artista/avisos" })), found: true };
}

/**
 * Push que acompaña a un correo (src/lib/email.ts): a la cuenta de cada destinatario, si tiene la app. Para los correos
 * que llevan al panel del creador (los de la organización ya salen por sus avisos). Nunca lanza.
 */
export async function pushToEmails(emails: string[], msg: PushMessage): Promise<void> {
  if (!emails.length || (!apnsConfig() && !fcmConfig())) return;
  try {
    const admin = createAdminClient();
    const ids: string[] = [];
    for (const e of new Set(emails.map((x) => x.trim().toLowerCase()).filter(Boolean))) {
      const { data, error } = await admin.rpc("find_user_by_email", { p_email: e });
      if (error) throw error;
      const id = data?.[0]?.id;
      if (id) ids.push(id);
    }
    await pushToUsers(ids, msg);
  } catch (e) {
    reportError("pushToEmails", e);
  }
}
