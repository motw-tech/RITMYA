"use server";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage } from "@/lib/metrics";
import { manualMedianMark } from "@/lib/manual-median";
import { approvalChecklist } from "@/lib/creator-review";
import type { ReviewStatus, TablesUpdate } from "@/lib/database.types";
import { accountBlockedMail, accountReactivatedMail, adminEmails, creatorApprovedMail, creatorChangesMail, creatorRejectedMail, creatorSuspendedMail, mailInfo, sendEmail, simpleMail } from "@/lib/email";
import { maskEmail } from "@/lib/admin-users";
import { authErrorEs } from "@/lib/auth-errors";
import { checked, dbErrorMessage, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { userContact } from "@/lib/notify";
import { addCreatorNotice, pushCreatorNotice } from "@/lib/creator-notices";
import { getCampaignFlow } from "@/lib/campaign-settings";
import { permissionError } from "@/lib/admin-permissions";
import { invalid, optionalInt, optionalNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";
import { formatMoney } from "@/lib/pricing";
import { COUNTRIES, LANGS, NICHES } from "@/lib/niches";
import { priceEurSchema } from "@/lib/creator/validation";
import { maskIban } from "@/lib/creator/fiscal";
import { ageCheck, ageFromBirthDate } from "@/lib/creator/demographics";

const LABELS: Record<string, string> = {
  display_name: "Nombre",
  email: "Email",
  country: "País",
  content_language: "Idioma",
  audience_country: "Audiencia principal",
  birth_date: "Fecha de nacimiento",
  suggested_override_eur: "Precio de partida fijado a mano",
  price_eur: "Precio fijado",
  internal_rating: "Valoración interna",
  internal_note: "Nota interna",
  handle: "Usuario",
  followers: "Seguidores",
  median_views: "Mediana de views",
  note: "Nota",
  reason: "Motivo",
};

/** Valoración y nota internas: viven en creator_private (solo admin), no en la fila que lee el creador (#72). */
async function saveCreatorPrivate(userId: string, patch: { internal_note?: string | null; internal_rating?: number | null; min_override_note?: string | null; min_override_at?: string | null; min_override_by?: string | null; below_minimum_at?: string | null }) {
  const admin = createAdminClient();
  return checked("creador: notas internas", await admin.from("creator_private").upsert({ user_id: userId, ...patch }, { onConflict: "user_id" }));
}

/** Cuenta social del creador: se lee de la base de datos y se comprueba que es de ese creador (#157). */
async function ownedAccount(creatorId: string, accountId: string) {
  const { data, error } = await createAdminClient().from("creator_accounts").select("*").eq("id", accountId).maybeSingle();
  if (error) return { error: dbErrorMessage(error, "No se pudo leer la cuenta.") };
  if (!data || data.creator_id !== creatorId) return { error: "Esa cuenta no es de este creador." };
  const gone = await deletedCreatorError(creatorId);
  if (gone) return { error: gone };
  return { account: data };
}

/** Cuenta dada de baja (anonimizada): la misma marca que lee la base de datos (creator_deleted). Su ficha queda en solo lectura. */
async function deletedCreatorError(creatorId: string): Promise<string | null> {
  const { data, error } = await createAdminClient().rpc("creator_deleted", { p_creator: creatorId });
  if (error) return dbErrorMessage(error);
  return data ? "Este creador dio de baja su cuenta: su ficha queda en solo lectura." : null;
}

/**
 * SEC-4: las acciones de la ficha de creador no tocan cuentas que ya no son de creador (un admin que fue creador
 * conserva su fila en creators; cambiarle el email daría acceso a su cuenta de admin).
 */
async function notCreatorError(id: string): Promise<string | null> {
  const { data, error } = await createAdminClient().from("profiles").select("role").eq("id", id).maybeSingle();
  if (error) return dbErrorMessage(error);
  return data && data.role !== "creator" ? "Esta cuenta ya no es de un creador: se gestiona desde su propia ficha." : null;
}

/** Campañas aceptadas y cobros abiertos del creador (para avisar al admin antes de ocultarlo o bloquearlo) (#265). */
async function openCommitments(creatorId: string): Promise<string | null> {
  const admin = createAdminClient();
  const [{ count: apps }, { data: payouts }] = await Promise.all([
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("creator_id", creatorId).eq("status", "accepted"),
    admin.from("payouts").select("net_cents, amount_cents").eq("creator_id", creatorId).in("status", ["requested", "invoice_received"]),
  ]);
  const parts = [
    apps ? `está aceptado en ${apps} campaña(s)` : "",
    payouts?.length ? `tiene ${payouts.length} cobro(s) abierto(s) por ${formatMoney(payouts.reduce((s, p) => s + (p.net_cents ?? p.amount_cents), 0))}` : "",
  ].filter(Boolean);
  return parts.length ? `Ojo: ${parts.join(" y ")}. Revisa sus campañas (darle de baja si procede) y sus cobros en Dinero.` : null;
}

const reviewSchema = z.object({
  id: uuid(),
  // changes = pedir cambios (nota obligatoria); rejected = rechazo definitivo; suspended = ocultar a los artistas.
  status: z.enum(["pending", "approved", "changes", "rejected", "suspended"]),
  note: z.string().trim().max(500).optional(),
  force: z.literal("1").optional(),
  // Motivo para aprobar sin llegar al mínimo para entrar (interno: el creador no lo ve). Obligatorio en ese caso.
  min_note: z.string().trim().max(500).optional(),
});

/**
 * Revisión del perfil (#170, #183, #265): aprobar exige los requisitos mínimos (o forzarlo con confirmación, que
 * queda registrada); «Pedir cambios» exige nota y «Rechazar» es una acción distinta con su propio correo.
 */
export async function setReviewStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const parsed = reviewSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error, LABELS);
  const { id, status, note, force, min_note } = parsed.data;
  const notCreator = await notCreatorError(id);
  if (notCreator) return { error: notCreator };
  if (status === "changes" && (note ?? "").length < 3) return { error: "Para pedir cambios escribe qué debe cambiar: es lo que recibirá el creador por correo.", fieldErrors: { note: "Obligatoria para pedir cambios." } };
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("creators").select("review_status, rejected_final, review_note").eq("user_id", id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!before) return { error: "Creador no encontrado." };
  // Una cuenta dada de baja no se revisa: aprobarla la volvería a enseñar a los artistas (misma marca que la BD).
  const { data: gone, error: goneError } = await admin.rpc("creator_deleted", { p_creator: id });
  if (goneError) return { error: dbErrorMessage(goneError) };
  if (gone) return { error: "Este creador dio de baja su cuenta: ya no se puede cambiar su revisión." };

  let missing: string[] = [];
  // Mínimo para entrar (TikTok, creator_minimum_status): aprobar sin llegar exige confirmar y escribir el motivo.
  let belowMinimum = false;
  if (status === "approved") {
    let checklist;
    try {
      checklist = await approvalChecklist(id);
    } catch (e) {
      return { error: e instanceof Error ? e.message : "No se pudo comprobar el perfil." };
    }
    // La edad no se puede forzar (C3): sin fecha de nacimiento o con una de menor, no se aprueba.
    const age = checklist.find((r) => r.key === "age" && !r.ok);
    if (age) return { error: `No se puede aprobar. ${age.label}.` };
    missing = checklist.filter((r) => !r.ok).map((r) => r.label.toLowerCase());
    belowMinimum = checklist.some((r) => r.key === "minimum" && !r.ok);
    const minNoteMissing = belowMinimum && (min_note ?? "").length < 3;
    if (missing.length && (!force || minNoteMissing)) {
      return {
        error: `Le falta: ${missing.join("; ")}.`,
        confirm: belowMinimum
          ? "¿Aprobarlo igualmente? No llega al mínimo para entrar: escribe el motivo de la excepción. Los artistas lo verán así y quedará registrado que lo forzaste, con tu nombre y el motivo (el creador no lo ve)."
          : "¿Aprobarlo igualmente? Los artistas lo verán así y quedará registrado que lo forzaste.",
        ...(belowMinimum ? { fieldErrors: { min_note: force ? "Escribe el motivo de la excepción (al menos 3 caracteres)." : "Motivo de la excepción: obligatorio para aprobar sin el mínimo." } } : {}),
      };
    }
    if (belowMinimum) {
      // La excepción se guarda antes que la aprobación: nunca hay un aprobado sin el mínimo y sin motivo registrado.
      if (!(await saveCreatorPrivate(id, { min_override_note: min_note, min_override_at: new Date().toISOString(), min_override_by: s.userId }))) return { error: "No se ha podido registrar el motivo de la excepción. Inténtalo de nuevo." };
    }
  }

  // «Pedir cambios» y «Rechazar» comparten review_status = rejected; rejected_final distingue el rechazo definitivo
  // (el creador no puede reenviar el perfil) de los cambios pedidos (D1-1).
  const dbStatus: ReviewStatus = status === "changes" ? "rejected" : status;
  const rejectedFinal = status === "rejected";
  const { error } = await admin.from("creators").update({ review_status: dbStatus, rejected_final: rejectedFinal, review_note: note || null }).eq("user_id", id);
  if (error) return { error: dbErrorMessage(error) };
  // Aprobado: ya no está «pendiente de revisar sin el mínimo» (AD5). La excepción, si la hubo, queda en min_override_*.
  if (status === "approved") await saveCreatorPrivate(id, { below_minimum_at: null });
  await audit(s.userId, `creator.${status}`, "creator", id, { before, after: { review_status: dbStatus, rejected_final: rejectedFinal, review_note: note || null }, ...(missing.length ? { forced: true, missing } : {}), ...(belowMinimum ? { minimum_override: min_note } : {}) });

  // Correo al creador. "Pendiente" no avisa.
  const info: string[] = [];
  if (status !== "pending") {
    // También en su panel (Avisos, 19/11/2026).
    const notice = {
      approved: { title: "Tu perfil está aprobado", body: "Ya puedes proponer tu precio en las campañas abiertas.", href: "/app/creador/campanas" },
      changes: { title: "Necesitamos cambios en tu perfil", body: note || "Revisa tu cuenta y vuelve a enviarla.", href: "/app/creador/cuenta" },
      rejected: { title: "No hemos podido aprobar tu perfil", body: note || null, href: "/app/creador/ayuda" },
      suspended: { title: "Tu perfil está suspendido", body: note || null, href: "/app/creador/ayuda" },
    }[status];
    if (notice) await addCreatorNotice(id, { ...notice, kind: "review" });
    const { email, name } = await userContact(id);
    // El correo de rechazo y el de suspensión llevan a Contacto (fuera del panel) y no van con push: se manda aparte.
    // Los demás, sin email, tampoco lo llevarían.
    if (notice && (!email || status === "rejected" || status === "suspended")) await pushCreatorNotice(id, notice);
    if (email) {
      const mail = status === "approved" ? creatorApprovedMail(email, name, (await getCampaignFlow()).pay_on) : status === "changes" ? creatorChangesMail(email, name, note ?? "") : status === "rejected" ? creatorRejectedMail(email, name, note) : creatorSuspendedMail(email, name, note ?? "");
      const r = await sendEmail(mail, { creator_id: id });
      info.push(mailInfo(r, email));
    } else info.push("No tiene email: no se ha enviado correo.");
  }
  if (status === "suspended") {
    const warn = await openCommitments(id);
    if (warn) info.push(warn);
  }
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${id}`);
  revalidatePath("/app/admin");
  return { ok: true, info: info.join(" ") || undefined };
}

export async function refreshMetrics(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  // `auto`: deja de respetar la mediana puesta a mano y guarda la que se lea.
  const parsed = z.object({ id: uuid(), account_id: uuid(), auto: z.literal("1").optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error);
  const own = await ownedAccount(parsed.data.id, parsed.data.account_id);
  if (!own.account) return { error: own.error };
  const acc = own.account;
  const releaseManual = parsed.data.auto === "1";
  try {
    await measureAndStoreAccount(acc.creator_id, acc.platform, acc.handle, { releaseManual });
    await audit(s.userId, "creator.refresh_metrics", "creator", acc.creator_id, { platform: acc.platform, handle: acc.handle, before: { followers: acc.followers, median_views_30d: acc.median_views_30d }, ...(releaseManual ? { manual_median_released: true } : {}) });
    revalidatePath(`/app/admin/creadores/${acc.creator_id}`);
    return { ok: true, info: acc.median_manual_at && !releaseManual ? "Leída. La mediana sigue siendo la que pusisteis a mano." : undefined };
  } catch (e) {
    return { error: scrapeErrorMessage(e) };
  }
}

/**
 * Bloquear o desbloquear el ACCESO a la cuenta (#265): distinto de ocultar el perfil a los artistas. Bloquear pide
 * motivo, banea en Auth y avisa al usuario por correo con el motivo.
 */
export async function setAccountStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "creator.delete");
  if (denied) return { error: denied };
  const parsed = z.object({ id: uuid(), status: z.enum(["active", "suspended"]), reason: z.string().trim().max(300).optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error, LABELS);
  const { id, status, reason } = parsed.data;
  if (id === s.userId) return { error: "No puedes bloquear tu propia cuenta." };
  if (status === "suspended" && (reason ?? "").length < 3) return { error: "Escribe el motivo del bloqueo: lo recibirá el usuario por correo.", fieldErrors: { reason: "Obligatorio para bloquear." } };
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("profiles").select("status, suspended_reason, role").eq("id", id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!before) return { error: "Usuario no encontrado." };
  if (before.role === "admin") return { error: "No se puede bloquear a un administrador desde aquí." };
  // Una baja no se desbloquea: la cuenta está anonimizada y su acceso cerrado para siempre.
  if (before.role === "creator") {
    const gone = await deletedCreatorError(id);
    if (gone) return { error: gone };
  }
  const after ={ status, suspended_reason: status === "suspended" ? reason || null : null };
  const { error } = await admin.from("profiles").update(after).eq("id", id);
  if (error) return { error: dbErrorMessage(error) };
  // La base de datos ya bloquea las escrituras de una cuenta suspendida (is_active); además se banea en Auth para
  // que no se emitan tokens nuevos ni se renueve la sesión (#73). Reactivar quita el baneo.
  const { error: banError } = await admin.auth.admin.updateUserById(id, { ban_duration: status === "suspended" ? "876000h" : "none" });
  if (banError) reportError("setAccountStatus: ban", banError, { id });
  // El registro va al objeto que corresponde al rol: «creator» o «profile» (artistas) (#321).
  await audit(s.userId, `account.${status}`, before.role === "creator" ? "creator" : "profile", id, { role: before.role, before: { status: before.status, suspended_reason: before.suspended_reason }, after, auth_ban: !banError });

  const info: string[] = [];
  if (banError) info.push(`Estado guardado, pero no se pudo ${status === "suspended" ? "bloquear" : "desbloquear"} el acceso en Auth (${banError.message}).`);
  if (before.status !== status) {
    const { email, name } = await userContact(id);
    if (email) info.push(mailInfo(await sendEmail(status === "suspended" ? accountBlockedMail(email, name, reason ?? "") : accountReactivatedMail(email, name), { creator_id: id }), email));
  }
  if (status === "suspended") {
    const warn = await openCommitments(id);
    if (warn) info.push(warn);
  }
  revalidatePath(`/app/admin/creadores/${id}`);
  revalidatePath("/app/admin/creadores");
  return { ok: true, info: info.join(" ") || undefined };
}

const profileSchema = z.object({
  id: uuid(),
  display_name: z.string().trim().min(1, "Falta el nombre.").max(80),
  email: z.string().trim().toLowerCase().email("Email no válido."),
  country: z.string().trim().refine((c) => COUNTRIES.some(([k]) => k === c), "Elige un país de la lista."),
  content_language: z.string().trim().refine((c) => LANGS.some(([k]) => k === c), "Elige un idioma de la lista."),
  audience_country: z.string().trim().min(2).max(10),
  // Vacío = se deja como estaba. Cualquier fecha real (también de menor: así queda bloqueado), C3.
  birth_date: z.string().trim().optional().refine((v) => !v || ageFromBirthDate(v) != null, "Fecha de nacimiento no válida."),
  niches: z.string().optional(),
  suggested_override_eur: optionalNumber(z.number().min(0).max(100_000)),
  // Mismos límites que el creador en su perfil: euros enteros de 1 a 10.000.
  price_eur: optionalNumber(priceEurSchema),
  internal_rating: optionalInt(1, 5),
  internal_note: z.string().trim().max(2000).optional(),
});

/** Nichos: en minúsculas, solo los conocidos y sin repetir (igual que en el alta manual) (#168). */
function cleanNiches(raw: string | undefined): string[] {
  const known = new Set<string>(NICHES.map(([k]) => k));
  return [...new Set((raw ?? "").split(",").map((x) => x.trim().toLowerCase()).filter((x) => x && known.has(x)))].slice(0, 5);
}

/** Edición completa de la ficha por el admin. */
export async function updateCreatorProfile(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const deniedManage = permissionError(s.profile, "platform.manage");
  if (deniedManage) return { error: deniedManage };
  // Tipo de sonidos: casillas (antes, texto libre que perdía sin avisar lo que no reconocía).
  const parsed = profileSchema.safeParse({ ...Object.fromEntries(formData), niches: formData.getAll("niches").map(String).join(",") });
  if (!parsed.success) return invalid(parsed.error, LABELS);
  const d = parsed.data;
  const gone = (await deletedCreatorError(d.id)) ?? (await notCreatorError(d.id));
  if (gone) return { error: gone };
  const admin = createAdminClient();
  const [{ data: before, error: e1 }, { data: profileBefore, error: e2 }] = await Promise.all([
    admin.from("creators").select("display_name, content_language, audience_country, birth_date, niches, price_cents, suggested_override_cents, suggested_price_cents").eq("user_id", d.id).maybeSingle(),
    admin.from("profiles").select("full_name, country").eq("id", d.id).maybeSingle(),
  ]);
  if (e1 || e2) return { error: dbErrorMessage(e1 ?? e2) };
  if (!before) return { error: "Creador no encontrado." };

  // Email (auth): cambiarlo da acceso a la cuenta (con «¿Olvidaste tu contraseña?»), así que exige su permiso propio
  // «Cambiar el email de una cuenta» (separado de «Enlaces de acceso», auditoría 01/12/2026) y se avisa a la dirección
  // antigua y a la nueva (#302). Queda registrado con el anterior y el nuevo (#158).
  const { data: u } = await admin.auth.admin.getUserById(d.id);
  const oldEmail = u?.user?.email ?? null;
  let emailChanged = false;
  if (u?.user && oldEmail?.toLowerCase() !== d.email) {
    const denied = permissionError(s.profile, "account.email");
    if (denied) {
      await audit(s.userId, "creator.email_change_denied", "creator", d.id, { email: d.email });
      return { error: denied, fieldErrors: { email: "Sin permiso para cambiar el email de la cuenta." } };
    }
    // Un email de ADMIN_EMAILS confirmado convierte la cuenta en admin: no se asigna a un creador desde aquí.
    if (adminEmails().map((e) => e.toLowerCase()).includes(d.email)) return { error: "Ese email está reservado para administradores.", fieldErrors: { email: "Reservado para administradores." } };
    const { error } = await admin.auth.admin.updateUserById(d.id, { email: d.email, email_confirm: true });
    if (error) return { error: `No se pudo cambiar el email: ${authErrorEs(error)}`, fieldErrors: { email: authErrorEs(error) } };
    await audit(s.userId, "creator.email_changed", "creator", d.id, { before: { email: oldEmail }, after: { email: d.email } });
    emailChanged = true;
    const name = d.display_name;
    const mails = [
      ...(oldEmail ? [simpleMail(oldEmail, "Hemos cambiado el email de tu cuenta", `Hola ${name}, el equipo de Ritmya ha cambiado el email de tu cuenta a ${maskEmail(d.email)}. A partir de ahora entras con esa dirección. Si no lo has pedido tú, responde a este correo cuanto antes.`, undefined, "account.email_changed")] : []),
      simpleMail(d.email, "Este es ahora el email de tu cuenta", `Hola ${name}, el equipo de Ritmya ha puesto esta dirección como email de tu cuenta${oldEmail ? ` (antes ${maskEmail(oldEmail)})` : ""}. Entra con ella; si no tienes contraseña, usa «¿Has olvidado tu contraseña?». Si no esperabas este cambio, responde a este correo.`, undefined, "account.email_changed"),
    ];
    const results = await Promise.all(mails.map((m) => sendEmail(m, { creator_id: d.id })));
    const failed = results.filter((r) => !r.ok && !r.skipped).length;
    if (failed) reportError("updateCreatorProfile: aviso de cambio de email", new Error(`${failed} correo(s) sin enviar`), { creator: d.id });
  }
  const profilePatch = { full_name: d.display_name, country: d.country };
  const { error: pe } = await admin.from("profiles").update(profilePatch).eq("id", d.id);
  if (pe) return { error: dbErrorMessage(pe) };

  const patch: TablesUpdate<"creators"> = {
    display_name: d.display_name,
    content_language: d.content_language,
    audience_country: d.audience_country,
    ...(d.birth_date ? { birth_date: d.birth_date } : {}),
    niches: cleanNiches(d.niches),
    price_cents: d.price_eur == null ? null : Math.round(d.price_eur * 100),
    // Vacío = sin valor manual: se usa el calculado (#166). Sin el campo en el formulario (ya no se muestra) se conserva.
    ...(formData.has("suggested_override_eur") ? { suggested_override_cents: d.suggested_override_eur == null ? null : Math.round(d.suggested_override_eur * 100) } : {}),
  };
  const { error } = await admin.from("creators").update(patch).eq("user_id", d.id);
  if (error) return { error: dbErrorMessage(error) };
  if (!(await saveCreatorPrivate(d.id, { internal_note: d.internal_note || null, internal_rating: d.internal_rating ?? null }))) return { error: "Ficha guardada, pero no la nota interna." };
  // Con la audiencia y el valor manual nuevos: si no hay valor manual, el sugerido se recalcula (#166).
  let suggested: number | null = null;
  let recomputeError: string | null = null;
  try {
    suggested = await recomputeCreatorPrice(d.id);
  } catch (e) {
    recomputeError = e instanceof Error ? e.message : "error";
  }
  // Los cambios ya están guardados: se registran siempre, también si falla el recálculo (#320).
  await audit(s.userId, "creator.update", "creator", d.id, {
    before: { ...before, ...profileBefore },
    after: { ...patch, ...profilePatch, ...(recomputeError ? {} : { suggested_price_cents: suggested }) },
    internal_note_changed: true,
    ...(recomputeError ? { recompute_error: recomputeError } : {}),
  });
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${d.id}`);
  if (recomputeError) return { ok: true, info: `Ficha guardada, pero no se pudo recalcular el sugerido: ${recomputeError}` };
  const notes = [emailChanged ? "Email cambiado: hemos avisado a la dirección antigua y a la nueva." : "", d.birth_date && ageCheck(d.birth_date) !== "ok" ? "Ojo: con esa fecha de nacimiento es menor de edad; no se le puede aprobar ni apuntar a campañas." : "", suggested != null && suggested !== before.suggested_price_cents ? `Sugerido: ${formatMoney(suggested)}.` : ""].filter(Boolean);
  return { ok: true, info: notes.join(" ") || undefined };
}

/** Edita las cifras de una cuenta social (y su verificación). Vacío = sin dato (null), nunca 0 (#167). */
export async function updateAccountAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const parsed = z
    .object({
      id: uuid(),
      account_id: uuid(),
      handle: z.string().trim().min(1, "Falta el usuario.").max(120),
      followers: optionalInt(0, 500_000_000),
      median_views: optionalInt(0, 1_000_000_000),
      verified: z.enum(["1", "0"]).default("0"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error, LABELS);
  const d = parsed.data;
  const own = await ownedAccount(d.id, d.account_id);
  if (!own.account) return { error: own.error };
  const admin = createAdminClient();
  const after = { handle: d.handle.replace(/^@/, ""), followers: d.followers ?? null, median_views_30d: d.median_views ?? null, verified: d.verified === "1" };
  const now = new Date().toISOString();
  const { error } = await admin.from("creator_accounts").update({ ...after, measured_at: now, median_manual_at: manualMedianMark(own.account, after, now) }).eq("id", d.account_id).eq("creator_id", d.id);
  if (error) return { error: dbErrorMessage(error) };
  try {
    await recomputeCreatorPrice(d.id);
  } catch (e) {
    reportError("updateAccountAdmin: recompute", e, { id: d.id });
  }
  const a = own.account;
  await audit(s.userId, "creator.account_update", "creator", d.id, { account_id: d.account_id, platform: a.platform, before: { handle: a.handle, followers: a.followers, median_views_30d: a.median_views_30d, verified: a.verified }, after });
  revalidatePath(`/app/admin/creadores/${d.id}`);
  return { ok: true };
}

/** Quita una cuenta social (con su historial de mediciones). Guarda una copia en el registro (#158). */
export async function deleteAccountAdmin(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const parsed = z.object({ id: uuid(), account_id: uuid() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error);
  const own = await ownedAccount(parsed.data.id, parsed.data.account_id);
  if (!own.account) return { error: own.error };
  const a = own.account;
  const admin = createAdminClient();
  const { error } = await admin.from("creator_accounts").delete().eq("id", a.id).eq("creator_id", parsed.data.id);
  if (error) return { error: dbErrorMessage(error) };
  try {
    await recomputeCreatorPrice(parsed.data.id);
  } catch (e) {
    reportError("deleteAccountAdmin: recompute", e, { id: parsed.data.id });
  }
  await audit(s.userId, "creator.account_delete", "creator", parsed.data.id, { account_id: a.id, snapshot: { platform: a.platform, handle: a.handle, url: a.url, followers: a.followers, median_views_30d: a.median_views_30d, verified: a.verified, link_status: a.link_status } });
  revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
  return { ok: true };
}

/**
 * Da de baja una cuenta. Sin actividad económica se borra entera; con movimientos, cobros o vídeos se anonimiza y
 * se banea en Auth, conservando el historial económico (#19). Antes se guarda una copia mínima en el registro (#158).
 */
/**
 * Baja de un creador desde el admin. Siempre se puede (reunión del 10/11/2026): si tiene algo pendiente (cobro en
 * curso, saldo sin cobrar, vídeos sin pagar, campañas, equipo de una organización), la primera llamada devuelve qué
 * es (`confirm`, `force`) y la segunda (`force`) lo resuelve: rechaza el cobro en curso (el dinero vuelve a su saldo),
 * lo saca de los equipos y hace la baja confirmando el saldo (#310: se conservan sus datos fiscales para pagarle).
 */
export async function deleteCreator(id: string, force = false): Promise<ActionState & { force?: boolean }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "creator.delete");
  if (denied) return { ok: false, error: denied };
  if (!uuid().safeParse(id).success) return { ok: false, error: "Identificador no válido." };
  if (id === s.userId) return { ok: false, error: "No puedes borrar tu propia cuenta." };
  const admin = createAdminClient();
  const { membershipsOf, leaveOrganizations } = await import("@/lib/admin-deletion");
  const [{ data: p, error: e1 }, { data: c, error: e2 }, teams, { data: open, error: e3 }, { count: inside, error: e4 }] = await Promise.all([
    admin.from("profiles").select("role, full_name, country, status").eq("id", id).maybeSingle(),
    admin.from("creators").select("display_name, review_status, price_cents, created_at").eq("user_id", id).maybeSingle(),
    membershipsOf(id),
    admin.from("payouts").select("id, net_cents, amount_cents, status").eq("creator_id", id).in("status", ["requested", "invoice_received"]),
    admin.from("campaign_applications").select("id", { count: "exact", head: true }).eq("creator_id", id).eq("status", "accepted"),
  ]);
  if (e1 || e2 || e3 || e4) return { ok: false, error: dbErrorMessage(e1 ?? e2 ?? e3 ?? e4) };
  if (!teams.ok) return { ok: false, error: teams.error };
  if (!p) return { ok: false, error: "Usuario no encontrado." };
  if (p.role === "admin") return { ok: false, error: "No se puede borrar a un administrador desde aquí." };
  // Solo creadores (#321): la persona de una organización se quita desde «Equipo» de su ficha, que avisa a la organización.
  if (p.role !== "creator" || !c) return { ok: false, error: "Esta cuenta no es de un creador. Si es de una organización, quítala desde «Equipo» en la ficha de la organización." };
  const { data: gone, error: goneError } = await admin.rpc("creator_deleted", { p_creator: id });
  if (goneError) return { ok: false, error: dbErrorMessage(goneError) };
  if (gone) return { ok: false, error: "Esta cuenta ya está dada de baja." };
  const [contact, { data: money, error: moneyError }] = await Promise.all([userContact(id), admin.rpc("creator_money_summary", { p_creator: id })]);
  if (moneyError) return { ok: false, error: "No se ha podido comprobar el saldo. Inténtalo de nuevo." };

  // Primera llamada: qué tiene pendiente y qué pasará si se sigue (segunda confirmación, «Eliminar igualmente»).
  if (!force) {
    const { deletionMoney } = await import("@/lib/bonus");
    const m = deletionMoney((money ?? {}) as Parameters<typeof deletionMoney>[0]);
    const lines: string[] = [];
    for (const o of open ?? []) lines.push(`Tiene un cobro en curso de ${formatMoney(o.net_cents ?? o.amount_cents)}${o.status === "invoice_received" ? " (con la factura recibida)" : ""}: se rechaza y el dinero vuelve a su saldo.`);
    if (m.balanceCents) lines.push(`Tiene ${formatMoney(m.balanceCents)} sin cobrar${(open ?? []).length ? " (sin contar el cobro)" : ""}: se conservan sus datos fiscales para pagárselo (el cobro se crea desde su ficha).`);
    if (m.awaitingCents) lines.push(`Tiene ${formatMoney(m.awaitingCents)} en vídeos aprobados sin pagar: con la baja no se pagan.`);
    if (m.lostBonusCents) lines.push(`Pierde ${formatMoney(m.lostBonusCents)} de bonus en juego.`);
    if (inside) lines.push(`Está dentro de ${inside} campaña(s): sale de ellas y se avisa a cada organización.`);
    for (const t of teams.rows) lines.push(`Está en el equipo de ${t.orgName}: sale del equipo${t.others ? "" : " y, como no queda nadie más, la organización queda en pausa"}.`);
    if (lines.length) return { ok: false, force: true, confirm: lines.join(" ") };
  }

  // Cobro en curso: se rechaza con el flujo de Dinero → Cobros (exige «Pagar cobros»; el dinero vuelve a su saldo).
  if (open?.length) {
    const deniedPay = permissionError(s.profile, "money.pay");
    if (deniedPay) return { ok: false, error: `Tiene un cobro en curso y para rechazarlo hace falta el permiso «Pagar cobros». ${deniedPay}` };
    const { setPayoutStatus } = await import("../dinero/actions");
    for (const o of open) {
      const fd = new FormData();
      fd.set("id", o.id);
      fd.set("status", "rejected");
      fd.set("note", "Cuenta dada de baja por Ritmya. Si te queda saldo, te lo pagaremos igualmente.");
      const r = await setPayoutStatus({}, fd);
      if (r.error) return { ok: false, error: `No se ha podido rechazar su cobro en curso: ${r.error}` };
    }
  }
  if (teams.rows.length) {
    const left = await leaveOrganizations(id, teams.rows);
    if (!left.ok) return { ok: false, error: left.error };
    await audit(s.userId, "creator.delete_left_teams", "creator", id, { orgs: teams.rows.map((t) => ({ org_id: t.orgId, name: t.orgName, role: t.role })), paused: left.paused });
  }

  const snapshot = { email: contact.email, full_name: p.full_name, display_name: c?.display_name ?? null, country: p.country, status: p.status, review_status: c?.review_status ?? null, price_cents: c?.price_cents ?? null, created_at: c?.created_at ?? null, money };
  const { removeCreatorAccount } = await import("@/lib/account-deletion");
  const reason = force ? "Baja desde el admin con cosas pendientes (confirmado)" : "Baja desde el admin";
  let r = await removeCreatorAccount(id, s.userId, reason);
  // Saldo sin cobrar (ya contado en la confirmación, con el cobro rechazado incluido): se confirma el importe de ahora.
  if (!r.ok && r.balanceCents) {
    if (!force) return { ok: false, force: true, confirm: `${r.error} Si sigues, el saldo queda pendiente de pago y se conservan sus datos fiscales para pagarle (el cobro se crea desde su ficha).` };
    r = await removeCreatorAccount(id, s.userId, reason, { confirmBalanceCents: r.balanceCents });
  }
  if (!r.ok) return { ok: false, error: r.openPayout ? "Sigue teniendo un cobro en curso: recarga la página y vuelve a intentarlo." : r.error };
  await audit(s.userId, "creator.delete_snapshot", "creator", id, { mode: r.mode, forced: force, payouts_rejected: (open ?? []).map((o) => o.id), snapshot });
  revalidatePath("/app/admin/creadores");
  revalidatePath("/app/admin");
  revalidatePath("/app/admin/dinero");
  const extra = [(open ?? []).length ? "Su cobro en curso se ha rechazado y el dinero ha vuelto a su saldo." : "", teams.rows.length ? `Ha salido del equipo de ${teams.rows.map((t) => t.orgName).join(", ")}.` : ""].filter(Boolean).join(" ");
  const base = r.mode === "anonymized" ? "Tenía historial de pagos: la cuenta se ha anonimizado y bloqueado, y se conservan sus movimientos y cobros." : "Cuenta borrada.";
  return { ok: true, info: extra ? `${base} ${extra}` : base };
}

/**
 * Cobro de un creador dado de baja (ya no puede entrar a pedirlo): crea el cobro de todo su disponible en su nombre
 * (función admin_request_payout → request_payout, con el admin como actor). Exige «Pagar cobros». No mueve dinero:
 * pagarlo sigue el flujo de Dinero → Cobros (factura o pago sin factura).
 */
export async function requestPayoutForDeleted(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { error: denied };
  const parsed = z.object({ id: uuid(), early: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Identificador no válido." };
  const notCreator = await notCreatorError(parsed.data.id);
  if (notCreator) return { error: notCreator };
  const { getCommissions, getPanelContent } = await import("@/lib/config");
  const admin = createAdminClient();
  const [com, panel, { data: prof, error: profError }] = await Promise.all([getCommissions(), getPanelContent(), admin.from("profiles").select("status").eq("id", parsed.data.id).maybeSingle()]);
  // Sin leer el perfil no se sabe si está activo: no se crea el cobro por la vía de los dados de baja (sin plazo ni comisión).
  if (profError) return { error: dbErrorMessage(profError) };
  // Creador activo (auditoría 15/11/2026): con sus mismas reglas que si lo pidiera él (plazo de cobro, % de gestión si es
  // anticipado y mínimo del panel). Dados de baja o suspendidos (no pueden pedirlo): todo su disponible, sin comisión.
  // La baja de cuenta deja el perfil suspendido: «activo» es no suspendido.
  const active = !!prof && prof.status !== "suspended";
  const { data, error } = active
    ? await admin.rpc("creator_request_payout", { p_creator: parsed.data.id, p_early_pct: com.early_payout_pct, p_min_cents: Math.round(panel.payout_min_eur * 100), p_wait_days: com.payout_wait_days, p_early: parsed.data.early === "1", p_early_min_cents: Math.round(com.early_payout_min_eur * 100), p_bank_fee_cents: Math.round(com.bank_transfer_fee_eur * 100) })
    : await admin.rpc("admin_request_payout", { p_creator: parsed.data.id, p_actor: s.userId, p_fee_pct: com.creator_withdraw_pct });
  if (error) {
    if (error.hint === "no_fiscal") return { error: active ? "No tiene datos de cobro completos (NIF e IBAN): rellénalos o pídeselos antes de crear el cobro." : "No tiene datos de cobro completos (NIF e IBAN, o el email de PayPal que dejó): rellénalos antes de crear el cobro." };
    if (error.hint === "below_early_minimum") return { error: `El cobro anticipado es a partir de ${formatMoney(Math.round(com.early_payout_min_eur * 100))}: crea el cobro sin anticipar.` };
    if (error.hint === "open_payout" || error.code === "23505") return { error: "Ya tiene un cobro en curso: gestiónalo desde Dinero → Cobros." };
    if (error.hint === "below_minimum") return { error: "No tiene saldo disponible para cobrar." };
    if (error.hint === "video_removed") return { error: `Lo que tiene disponible es de vídeos borrados o archivados: no se puede cobrar hasta que los vuelva a publicar. ${error.message}` };
    return { error: dbErrorMessage(error) };
  }
  const r = data as { payout_id: string; amount_cents: number; fee_cents: number; net_cents: number };
  await audit(s.userId, active ? "payout.requested_by_admin" : "payout.requested_for_deleted", "payout", r.payout_id, { creator_id: parsed.data.id, amount_cents: r.amount_cents, fee_cents: r.fee_cents, net_cents: r.net_cents, early: active && parsed.data.early === "1" });
  revalidatePath(`/app/admin/creadores/${parsed.data.id}`);
  revalidatePath("/app/admin/dinero");
  revalidatePath("/app/admin");
  return { ok: true, info: `Cobro creado: ${formatMoney(r.net_cents)} a pagar${r.fee_cents ? ` (${formatMoney(r.fee_cents)} de comisiones: cobro anticipado y/o transferencia a un banco que no es Revolut)` : ""}. Págalo desde Dinero → Cobros.` };
}


/**
 * Datos de cobro de un creador desde el admin (decisiones del 07/11/2026: el admin lo puede todo y se ve). Exige
 * «Pagar cobros». Un cobro abierto pasa al IBAN nuevo (salvo si ya está en una remesa o en Adyen). Se avisa al creador.
 */
export async function saveCreatorFiscalAdmin(creatorId: string, input: import("@/lib/creator/validation").FiscalInput): Promise<{ ok: boolean; error?: string; field?: string; fieldErrors?: Record<string, string> }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.pay");
  if (denied) return { ok: false, error: denied };
  if (!uuid().safeParse(creatorId).success) return { ok: false, error: "Creador no válido." };
  const notCreator = await notCreatorError(creatorId);
  if (notCreator) return { ok: false, error: notCreator };
  const { allIssues, fiscalSchema, fiscalKindOf } = await import("@/lib/creator/validation");
  const p = fiscalSchema.safeParse(input);
  if (!p.success) return { ok: false, ...allIssues(p.error) };
  const kind = fiscalKindOf(p.data);
  const admin = createAdminClient();
  const { data: row, error: readError } = await admin.from("creators").select("fiscal").eq("user_id", creatorId).maybeSingle();
  if (readError) return { ok: false, error: dbErrorMessage(readError) };
  if (!row) return { ok: false, error: "Creador no encontrado." };
  const before = (row.fiscal ?? null) as { iban?: string; paypal_email?: string } | null;
  const destBefore = before ? before.iban || before.paypal_email || "" : "";
  const ibanChanged = !!destBefore && destBefore !== p.data.iban;
  // Las remesas y Adyen pagan al IBAN de la ficha, y la lista de Cobros enseña payouts.destination. El admin sí puede
  // cambiarlo con un cobro en curso (es la vía de Ayuda cuando el creador no puede), pero entonces el cobro abierto pasa
  // también al IBAN nuevo, para que lo que se ve sea lo que se paga. No si ya está saliendo (remesa o Adyen).
  let openIds: string[] = [];
  if (ibanChanged) {
    const { data: open, error: e1 } = await admin.from("payouts").select("id, method, batch_id, transfer_provider_ref, transfer_claimed_at").eq("creator_id", creatorId).in("status", ["requested", "invoice_received"]);
    if (e1) return { ok: false, error: dbErrorMessage(e1) };
    const bank = (open ?? []).filter((x) => x.method !== "paypal");
    if (bank.some((x) => x.batch_id || x.transfer_provider_ref || x.transfer_claimed_at)) return { ok: false, error: "Su cobro en curso ya está en una remesa o en una transferencia de Adyen al IBAN anterior: anula la remesa (o espera a que se resuelva) antes de cambiar el IBAN.", field: "iban" };
    openIds = bank.map((x) => x.id);
  }
  // Con el IBAN cambiado (o puesto por primera vez) por el admin, 72 h sin pagar a ese IBAN (SEC-2).
  const prevHold = (row.fiscal as { iban_changed_by_admin_at?: string } | null)?.iban_changed_by_admin_at;
  const ibanSetByAdmin = destBefore !== p.data.iban;
  const fiscal = { ...p.data, kind, is_company: kind === "empresa", vat_registered: kind === "autonomo", iban: p.data.iban, paypal_email: undefined, iban_changed_by_admin_at: ibanSetByAdmin ? new Date().toISOString() : prevHold };
  const { error } = await admin.from("creators").update({ fiscal: JSON.parse(JSON.stringify(fiscal)) }).eq("user_id", creatorId);
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (openIds.length) {
    const { error: dErr } = await admin.from("payouts").update({ destination: p.data.iban }).in("id", openIds).in("status", ["requested", "invoice_received"]).is("batch_id", null);
    if (dErr) reportError("datos de cobro por el admin: destino del cobro abierto", dErr, { creatorId });
  }
  await audit(s.userId, "creator.fiscal_by_admin", "creator", creatorId, { kind, ...(ibanChanged ? { from: destBefore.includes("@") ? "PayPal" : maskIban(destBefore), to: maskIban(p.data.iban), open_payouts_moved: openIds.length } : {}) });
  const { email, name } = await userContact(creatorId);
  if (email) await sendEmail(simpleMail(email, "Ritmya ha actualizado tus datos de cobro", `Hola ${name}, desde Ritmya hemos actualizado tus datos de cobro en tu nombre.${ibanSetByAdmin ? " Por seguridad, durante 72 horas no te pagaremos a la cuenta nueva." : ""} Si no lo esperabas, respóndenos a este correo.`, undefined, "creator.fiscal_by_admin"), { creator_id: creatorId });
  revalidatePath(`/app/admin/creadores/${creatorId}`);
  revalidatePath("/app/creador/dinero");
  return { ok: true };
}


const macroSchema = z.object({
  id: uuid(),
  macro: z.enum(["on"]).optional(),
  content_creator: z.enum(["on"]).optional(),
  macro_price_eur: optionalNumber(z.number().min(1, "Mínimo 1 €.").max(100_000, "Ese precio es demasiado alto.")),
  macro_fee_pct: optionalNumber(z.number().min(0, "Entre 0 y 50 %.").max(50, "Entre 0 y 50 %.")),
  // Creador de contenido de música: precio de sus colaboraciones directas (no cambia sus rangos en campañas).
  fixed_price_eur: optionalNumber(z.number().min(1, "Mínimo 1 €.").max(100_000, "Ese precio es demasiado alto.")),
});

/**
 * Macroinfluencer (16/11/2026): precio fijo por vídeo pactado por Ritmya (lo que cobra el creador en sus colaboraciones
 * macro, aparte de las campañas normales) y, si se quiere, una comisión especial (vacía = la general). Quitarle la marca
 * no toca las propuestas ya hechas: conservan su precio y su comisión.
 */
export async function setCreatorMacro(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const parsed = macroSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return invalid(parsed.error, { macro_price_eur: "Precio fijo", macro_fee_pct: "Comisión especial", fixed_price_eur: "Precio de colaboración de contenido" });
  const d = parsed.data;
  const on = d.macro === "on";
  if (on && d.macro_price_eur == null) return { error: "Indica el precio fijo por vídeo.", fieldErrors: { macro_price_eur: "Obligatorio para un macroinfluencer." } };
  const gone = (await deletedCreatorError(d.id)) ?? (await notCreatorError(d.id));
  if (gone) return { error: gone };
  const admin = createAdminClient();
  const { data: before, error: e1 } = await admin.from("creators").select("macro, macro_price_cents, macro_fee_pct, content_creator, fixed_price_cents").eq("user_id", d.id).maybeSingle();
  if (e1) return { error: dbErrorMessage(e1) };
  if (!before) return { error: "Creador no encontrado." };
  // Creador de contenido (auditoría de Joan, 05/12/2026: A8): se marca aquí, con el tipo de perfil.
  const content = d.content_creator === "on";
  // Su precio de colaboración (auditoría final, 21/12/2026): obligatorio para marcarlo; sin el campo en el formulario
  // (no es creador de contenido) se conserva el que tenía, nunca se borra por omisión.
  if (content && d.fixed_price_eur == null) return { error: "Indica su precio de colaboración.", fieldErrors: { fixed_price_eur: "Obligatorio para un creador de contenido." } };
  const fixedCents = formData.has("fixed_price_eur") && d.fixed_price_eur != null ? Math.round(d.fixed_price_eur * 100) : before.fixed_price_cents;
  const patch: TablesUpdate<"creators"> = on
    ? { macro: true, macro_price_cents: Math.round(d.macro_price_eur! * 100), macro_fee_pct: d.macro_fee_pct ?? null, content_creator: content, fixed_price_cents: fixedCents }
    : { macro: false, macro_price_cents: null, macro_fee_pct: null, content_creator: content, fixed_price_cents: fixedCents };
  // SEC-5: el precio fijo y la comisión de macro son dinero: cambiarlos pide «Ajustar dinero».
  if (patch.macro_price_cents !== before.macro_price_cents || patch.macro_fee_pct !== before.macro_fee_pct || patch.fixed_price_cents !== before.fixed_price_cents) {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: `Cambiar el precio de un macroinfluencer o de un creador de contenido, o su comisión: ${deniedMoney.charAt(0).toLowerCase()}${deniedMoney.slice(1)}` };
  }
  const { error } = await admin.from("creators").update(patch).eq("user_id", d.id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, on ? (before.macro ? "creator.macro_updated" : "creator.macro_on") : "creator.macro_off", "creator", d.id, { before, after: patch });
  if (before.fixed_price_cents !== fixedCents) await audit(s.userId, "creator.fixed_price", "creator", d.id, { before: { fixed_price_cents: before.fixed_price_cents }, after: { fixed_price_cents: fixedCents } });
  if (before.content_creator !== content) await audit(s.userId, content ? "creator.content_on" : "creator.content_off", "creator", d.id, {});
  revalidatePath("/app/admin/creadores");
  revalidatePath(`/app/admin/creadores/${d.id}`);
  revalidatePath("/app/artista/macroinfluencers");
  const contentText = (content ? " Marcado como creador de contenido." : "") + (content && fixedCents != null ? ` Precio de colaboración: ${formatMoney(fixedCents)} por vídeo.` : "");
  return { ok: true, info: (on ? `Macroinfluencer: ${formatMoney(patch.macro_price_cents!)} por vídeo.` : before.macro ? "Ya no es macroinfluencer." : "Guardado.") + contentText };
}
