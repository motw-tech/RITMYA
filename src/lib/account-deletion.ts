import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { checked, logActivity, reportError } from "@/lib/db";
import { formatMoney } from "@/lib/pricing";
import { deletionMoney } from "@/lib/bonus";
import { notifyOrg } from "@/lib/notify";
import { revokeAppleTokens } from "@/lib/apple-auth";

/**
 * Baja de un creador (#19, #35). Los registros económicos (movimientos, cobros, facturas, vídeos aprobados)
 * se conservan por obligación fiscal (RGPD art. 17.3.b): si existen, la cuenta se anonimiza y se banea en Auth
 * en lugar de borrarse. Si no hay ninguna actividad económica, se borra entera. En ambos casos se eliminan de
 * Storage los archivos personales que no justifican ningún pago.
 *
 * Saldo sin cobrar (#310): si el creador tiene dinero disponible o pendiente, o vídeos aprobados sin pagar, la baja se
 * para y devuelve el importe a confirmar (`balanceCents` = saldo + vídeos sin pagar; `unpaidCents` = solo el saldo);
 * solo sigue si quien la pide confirma ese mismo importe (`confirmBalanceCents`). Con saldo se conservan sus datos
 * fiscales (IBAN) para poder pagarle (el admin le crea el cobro desde su ficha). Los vídeos aprobados sin pagar se
 * liberan: con la baja ya no se pagan ni se cargan a la organización (release_creator_commitments y pay_video).
 * Al anonimizar se quitan también sus identidades OAuth, para que pueda volver a registrarse con Google o Discord.
 * Si entró con Apple, se revocan sus tokens en Apple (App Store 5.1.1(v)); un fallo de Apple queda en el registro de
 * errores y no para la baja. Lo que no tiene vuelta atrás (Apple y los archivos de Storage) va al final, cuando la base
 * de datos y Auth ya han quedado bien (auditoría 01/12/2026); un fallo de Auth se devuelve en el resultado.
 */
export async function removeCreatorAccount(
  userId: string,
  actorId: string,
  reason: string,
  opts: { confirmBalanceCents?: number } = {},
): Promise<{ ok: boolean; error?: string; mode?: "deleted" | "anonymized"; balanceCents?: number; unpaidCents?: number; awaitingCents?: number; openPayout?: boolean }> {
  const admin = createAdminClient();
  const { data: open } = await admin.from("payouts").select("id").eq("creator_id", userId).in("status", ["requested", "invoice_received"]).limit(1);
  // El texto va dirigido al creador (lo ve en Mi cuenta); el admin muestra el suyo con `openPayout`.
  if (open?.length) return { ok: false, openPayout: true, error: "Tienes un cobro en curso: espera a que te lo paguemos o escríbenos a hola@ritmya.com si necesitas borrar la cuenta antes." };

  const { data: summary, error: se } = await admin.rpc("creator_money_summary", { p_creator: userId });
  if (se) return { ok: false, error: "No se ha podido comprobar el saldo. Inténtalo de nuevo." };
  // Los bonus pendientes no cuentan como saldo: con la baja se anulan (G5), igual que los que están en juego.
  const money = deletionMoney((summary ?? {}) as Parameters<typeof deletionMoney>[0]);
  const balanceCents = money.balanceCents;
  // Se confirma el saldo sin cobrar y lo que tiene en vídeos aprobados sin pagar (sin publicar, con el enlace por
  // verificar o esperando saldo de la organización): con la baja esos vídeos se liberan y ya no se pagan
  // (release_creator_commitments y pay_video).
  if (money.confirmCents > 0 && opts.confirmBalanceCents !== money.confirmCents) {
    const parts = [
      balanceCents ? `Tiene ${formatMoney(balanceCents)} sin cobrar (${formatMoney(money.availableCents)} disponibles y ${formatMoney(money.pendingCents)} pendientes).` : "",
      money.awaitingCents ? `Tiene ${formatMoney(money.awaitingCents)} en vídeos aprobados sin pagar (sin publicar, con el enlace por verificar o esperando el pago): con la baja no se pagan.` : "",
      money.lostBonusCents ? `Pierde ${formatMoney(money.lostBonusCents)} de bonus por vídeo en juego.` : "",
    ];
    return { ok: false, balanceCents: money.confirmCents, unpaidCents: balanceCents, awaitingCents: money.awaitingCents, error: parts.filter(Boolean).join(" ") };
  }

  const count = async (table: "earnings" | "payouts" | "campaign_videos" | "campaign_applications", col: string) => {
    const { count: n } = await admin.from(table).select("id", { count: "exact", head: true }).eq(col, userId);
    return n ?? 0;
  };
  const [earnings, payouts, videos, apps, referred] = await Promise.all([
    count("earnings", "creator_id"),
    count("payouts", "creator_id"),
    count("campaign_videos", "creator_id"),
    count("campaign_applications", "creator_id"),
    admin.from("earnings").select("id", { count: "exact", head: true }).eq("source_creator_id", userId).then((r) => r.count ?? 0),
  ]);
  const hasHistory = earnings + payouts + videos + apps + referred > 0;

  // Archivos que se conservan: facturas de cobros y vídeos aprobados/anulados (justifican pagos).
  const [{ data: keepPayouts }, { data: keepVideos }] = await Promise.all([
    admin.from("payouts").select("invoice_path").eq("creator_id", userId).not("invoice_path", "is", null),
    admin.from("campaign_videos").select("file_path").eq("creator_id", userId).in("status", ["approved", "cancelled"]).not("file_path", "is", null),
  ]);
  const keep = new Set<string>([...(keepPayouts ?? []).map((p) => p.invoice_path ?? ""), ...(keepVideos ?? []).map((v) => v.file_path ?? "")]);
  // Orden (auditoría 01/12/2026): primero la base de datos y Auth y, solo cuando han ido bien, lo que no tiene vuelta
  // atrás (revocar Apple y borrar sus archivos de Storage). Si algo falla a medias, la cuenta no se queda sin archivos y
  // la baja se puede repetir. El email y los nombres se leen antes de cambiarlos, para limpiarlos de los registros.
  const { data: who } = await admin.from("creators").select("display_name").eq("user_id", userId).maybeSingle();
  const personal = await personalData(userId, [who?.display_name]);
  const removeAllFiles = async () => {
    await removeFiles("privado", [`${userId}/stats`, `${userId}/videos`, `${userId}/facturas`], keep);
    await removeFiles("media", [`avatars/${userId}`], new Set());
  };

  if (!hasHistory) {
    await scrubPersonalData(userId, personal);
    // Apple va justo antes de borrar el usuario. Si la revocación queda pendiente, su fila sobrevive al borrado
    // (apple_tokens.user_id pasa a null, ON DELETE SET NULL) y la tarea diaria la sigue reintentando.
    const apple = await revokeAppleTokens(userId);
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) {
      reportError("baja de cuenta", error, { userId });
      return { ok: false, error: "No se ha podido completar la baja. Inténtalo de nuevo en unos minutos o escríbenos." };
    }
    await removeAllFiles();
    await logActivity(actorId === userId ? null : actorId, "creator.delete", "creator", userId, { reason, apple });
    return { ok: true, mode: "deleted" };
  }

  // Vídeos aprobados sin pagar: se liberan de la bolsa y del saldo comprometido de la organización (#310).
  const { error: re } = await admin.rpc("release_creator_commitments", { p_creator: userId, p_actor: actorId === userId ? null : actorId, p_reason: "" });
  if (re) return { ok: false, error: "No se han podido liberar sus vídeos aprobados sin pagar. Inténtalo de nuevo." };
  // Bonus en juego o pendientes de sus vídeos publicados: se anulan (G5). El reservado vuelve a la bolsa y el pendiente
  // se cancela, con lo que su cargo vuelve a la organización.
  const { data: voided, error: ve } = await admin.rpc("void_creator_bonuses", { p_creator: userId, p_actor: actorId === userId ? null : actorId });
  if (ve) return { ok: false, error: "No se han podido anular sus bonus en juego. Inténtalo de nuevo." };

  // Anonimizar: fuera los datos personales que no hacen falta para la contabilidad.
  const now = new Date().toISOString();
  // Antes de anonimizar: en qué campañas estaba dentro, para avisar a cada organización.
  const { data: leftApps } = await admin.from("campaign_applications").select("campaign_id").eq("creator_id", userId).eq("status", "accepted");
  checked("baja: retirar propuestas", await admin.from("campaign_applications").update({ status: "withdrawn", counter_note: "Cuenta dada de baja", decided_at: now }).eq("creator_id", userId).in("status", ["requested", "countered", "accepted"]));
  await notifyOrgsOfLeave(userId, who?.display_name ?? "Un creador", (leftApps ?? []).map((a) => a.campaign_id));
  checked("baja: rechazar vídeos pendientes", await admin.from("campaign_videos").update({ status: "rejected", org_comment: "El creador dio de baja su cuenta" }).eq("creator_id", userId).in("status", ["submitted", "changes_requested"]));
  checked("baja: cuentas sociales", await admin.from("creator_accounts").delete().eq("creator_id", userId));
  checked("baja: estadísticas", await admin.from("stats_uploads").delete().eq("creator_id", userId));
  checked("baja: notas internas", await admin.from("creator_private").delete().eq("user_id", userId));
  // Sus iPhone dejan de recibir avisos (auditoría 01/12/2026): la fila de Auth se conserva, así que no se borran solos.
  checked("baja: dispositivos push", await admin.from("push_devices").delete().eq("user_id", userId));
  const { error: e1 } = await admin
    .from("creators")
    .update({
      display_name: "Creador dado de baja",
      avatar_url: null,
      niches: [],
      // Perfil personal (auditoría 01/12/2026): fuera fecha de nacimiento, ciudad, género, portfolio y artistas.
      birth_date: null,
      city: null,
      gender: null,
      portfolio_urls: [],
      favorite_artists: [],
      review_status: "suspended",
      review_note: "Cuenta dada de baja",
      fiscal: payouts > 0 || balanceCents > 0 ? undefined : null,
    })
    .eq("user_id", userId);
  if (e1) {
    reportError("baja de cuenta", e1, { userId });
    return { ok: false, error: "No se ha podido completar la baja. Inténtalo de nuevo en unos minutos o escríbenos." };
  }
  await scrubPersonalData(userId, personal);
  const { error: e2 } = await admin.from("profiles").update({ full_name: "Usuario dado de baja", status: "suspended", suspended_reason: "Cuenta dada de baja" }).eq("id", userId);
  if (e2) {
    reportError("baja de cuenta", e2, { userId });
    return { ok: false, error: "No se ha podido completar la baja. Inténtalo de nuevo en unos minutos o escríbenos." };
  }
  const auth = await anonymizeAuth(userId, "baja");
  // Sin la cuenta de Auth anonimizada y bloqueada no se sigue (auditoría 01/12/2026): se devuelve el error y la baja se
  // puede repetir; Apple y los archivos quedan para entonces.
  if (auth === "auth") return { ok: false, error: AUTH_ERROR };
  const apple = await revokeAppleTokens(userId);
  await removeAllFiles();
  await logActivity(actorId === userId ? null : actorId, "creator.anonymized", "creator", userId, { reason, earnings, payouts, videos, balance_cents: balanceCents, unpaid_videos_cents: money.awaitingCents, bonus_voided: voided ?? null, apple, auth });
  if (auth === "oauth") return { ok: false, mode: "anonymized", error: OAUTH_ERROR };
  return { ok: true, mode: "anonymized" };
}

const AUTH_ERROR = "Hemos anonimizado los datos, pero no se ha podido bloquear la cuenta. Inténtalo de nuevo en unos minutos o escríbenos.";
const OAUTH_ERROR = "La cuenta se ha anonimizado y bloqueado, pero no se han podido quitar sus accesos de Google o Discord. Inténtalo de nuevo en unos minutos o escríbenos.";

/**
 * Anonimiza y bloquea la cuenta en Auth y quita sus identidades OAuth. Devuelve el resultado en lugar de dejarlo solo en
 * el registro (auditoría 01/12/2026): "auth" = no se ha podido bloquear; "oauth" = bloqueada, pero con sus accesos de
 * Google/Discord.
 */
async function anonymizeAuth(userId: string, label: string): Promise<"ok" | "auth" | "oauth"> {
  const admin = createAdminClient();
  const { error: e3 } = await admin.auth.admin.updateUserById(userId, {
    email: `baja-${userId}@usuarios.viralizamos.invalid`,
    email_confirm: true,
    ban_duration: "876000h",
    // La marca de baja va en app_metadata: user_metadata la puede cambiar el propio usuario (creator_deleted la lee).
    app_metadata: { deleted: true },
  });
  if (e3) {
    reportError(`${label}: auth`, e3, { userId });
    return "auth";
  }
  // Sin sus accesos de Google/Discord (D1-3): si vuelve con ellos se le crea una cuenta nueva en lugar de chocar con
  // la anonimizada (baneada). Solo funciona sobre la cuenta ya anonimizada (email baja-…), por eso va después.
  const { error: e4 } = await admin.rpc("drop_oauth_identities", { p_user: userId });
  if (e4) {
    reportError(`${label}: identidades OAuth`, e4, { userId });
    return "oauth";
  }
  return "ok";
}

type Personal = { email: string; names: string[] };

/** Email y nombres de la persona, leídos antes de anonimizarla, para quitarlos después de los registros. */
async function personalData(userId: string, extraNames: (string | null | undefined)[] = []): Promise<Personal> {
  const admin = createAdminClient();
  const { data: u } = await admin.auth.admin.getUserById(userId);
  const { data: p } = await admin.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  const names = [p?.full_name, ...extraNames].filter((n): n is string => !!n && n.trim().length >= 3);
  return { email: u?.user?.email ?? "", names };
}

/**
 * Quita el email y el nombre de la persona de email_log y activity_log (decisión del 07/11/2026: se quedan los
 * identificadores; lo económico se conserva por ley). Un fallo no para la baja.
 */
async function scrubPersonalData(userId: string, personal: Personal) {
  const { error } = await createAdminClient().rpc("scrub_personal_data", { p_user: userId, p_email: personal.email, p_names: personal.names });
  if (error) reportError("baja: limpiar datos personales", error, { userId });
}

/**
 * Aviso a cada organización de las campañas en las que estaba dentro (el mismo que «deja la campaña»): sus vídeos en
 * revisión se descartan. Un fallo no para la baja (queda en el registro de errores).
 */
async function notifyOrgsOfLeave(userId: string, name: string, campaignIds: string[]) {
  if (!campaignIds.length) return;
  const { data: camps, error } = await createAdminClient().from("campaigns").select("id, name, org_id").in("id", [...new Set(campaignIds)]);
  if (error) return reportError("baja: avisar a las organizaciones", error, { userId });
  for (const c of camps ?? []) {
    try {
      await notifyOrg(c.org_id, `${name} ha dejado ${c.name}`, `${name} ha dado de baja su cuenta y deja la campaña «${c.name}». Sus vídeos en revisión se descartan.`, `/app/artista/campanas/${c.id}?t=creadores`);
    } catch (e) {
      reportError("baja: avisar a la organización", e, { userId, campaignId: c.id });
    }
  }
}

/** Borra los archivos de las carpetas indicadas salvo los de `keep`. */
async function removeFiles(bucket: "privado" | "media", folders: string[], keep: Set<string>) {
  const admin = createAdminClient();
  for (const folder of folders) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 1000 });
    if (error) {
      reportError(`baja: listar ${bucket}/${folder}`, error);
      continue;
    }
    const paths = (data ?? []).filter((f) => f.id).map((f) => `${folder}/${f.name}`).filter((p) => !keep.has(p));
    if (paths.length) {
      const { error: e } = await admin.storage.from(bucket).remove(paths);
      if (e) reportError(`baja: borrar ${bucket}/${folder}`, e);
    }
  }
}

/**
 * Baja de una persona de artista, sello o distribuidora (App Store 5.1.1(v): quien crea una cuenta tiene que poder
 * borrarla). La organización y su dinero no son de la persona: se conservan (obligación fiscal) y, si era la única
 * persona activa, la organización queda pausada y se avisa a los admins para devolver el saldo si lo piden. Si había
 * más gente y era la propietaria, pasa a serlo la persona activa más antigua. La cuenta se anonimiza y se banea
 * (igual que la de un creador con historial), se revoca Sign in with Apple y se quitan sus identidades OAuth.
 */
export async function removeArtistAccount(userId: string, actorId: string, reason: string): Promise<{ ok: boolean; error?: string; pausedOrgs?: string[] }> {
  const admin = createAdminClient();
  const { data: mine, error: me } = await admin.from("organization_members").select("id, org_id, role, email, full_name").eq("user_id", userId).in("status", ["active", "invited"]);
  if (me) return { ok: false, error: "No se ha podido comprobar tu organización. Inténtalo de nuevo." };
  const pausedOrgs: string[] = [];
  for (const m of mine ?? []) {
    const { data: others } = await admin.from("organization_members").select("id, role").eq("org_id", m.org_id).eq("status", "active").neq("user_id", userId).order("joined_at", { ascending: true });
    if (!others?.length) {
      checked("baja artista: pausar organización", await admin.from("organizations").update({ status: "paused" }).eq("id", m.org_id));
      pausedOrgs.push(m.org_id);
    } else if (m.role === "owner" && !others.some((o) => o.role === "owner")) {
      checked("baja artista: nueva propietaria", await admin.from("organization_members").update({ role: "owner" }).eq("id", others[0].id));
    }
  }
  // Apple va después de la base de datos y de Auth (auditoría 01/12/2026): si algo falla antes, la baja se puede repetir.
  await scrubPersonalData(userId, await personalData(userId, (mine ?? []).map((m) => m.full_name)));
  // Fuera los datos personales de sus membresías (la fila se queda para el historial de la organización).
  checked(
    "baja artista: membresías",
    await admin.from("organization_members").update({ status: "removed", full_name: null, email: `baja-${userId}@usuarios.viralizamos.invalid` }).eq("user_id", userId),
  );
  const { error: e2 } = await admin.from("profiles").update({ full_name: "Usuario dado de baja", status: "suspended", suspended_reason: "Cuenta dada de baja" }).eq("id", userId);
  if (e2) {
    reportError("baja de cuenta", e2, { userId });
    return { ok: false, error: "No se ha podido completar la baja. Inténtalo de nuevo en unos minutos o escríbenos." };
  }
  // Sus iPhone dejan de recibir avisos (auditoría 01/12/2026): la fila de Auth se conserva, así que no se borran solos.
  checked("baja artista: dispositivos push", await admin.from("push_devices").delete().eq("user_id", userId));
  const auth = await anonymizeAuth(userId, "baja artista");
  // Sin la cuenta de Auth bloqueada no se revoca Apple (se puede repetir la baja), pero el aviso de la organización
  // pausada sale igual: al repetirla ya no estaría en ninguna organización activa.
  const apple = auth === "auth" ? "skipped" : await revokeAppleTokens(userId);
  await logActivity(actorId === userId ? null : actorId, "artist.delete", "profile", userId, { reason, paused_orgs: pausedOrgs, apple, auth });
  if (pausedOrgs.length) {
    const { data: orgs } = await admin.from("organizations").select("id, name").in("id", pausedOrgs);
    const { mailAdmins } = await import("@/lib/campaign-flow");
    for (const o of orgs ?? []) {
      mailAdmins(
        "baja de artista",
        { name: o.name, email: "hola@ritmya.com" },
        `La única persona activa de ${o.name} ha borrado su cuenta. La organización queda pausada: revisa sus campañas en marcha y, si queda saldo, devuélvelo cuando lo pidan.`,
        // Solo la ruta: contactNotificationMail antepone siteUrl().
        `/app/admin/artistas/${o.id}`,
      );
    }
  }
  if (auth === "auth") return { ok: false, error: AUTH_ERROR, pausedOrgs };
  if (auth === "oauth") return { ok: false, error: OAUTH_ERROR, pausedOrgs };
  return { ok: true, pausedOrgs };
}
