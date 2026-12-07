"use server";
import { fetchAll } from "@/lib/paginate";
import type { Json } from "@/lib/database.generated";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessLinkFor, createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { campaignStatusMail, mailInfo, mailsInfo, memberRemovedMail, sendEmail, sendEmails, simpleMail } from "@/lib/email";
import { notifyOrg } from "@/lib/notify";
import { after } from "next/server";
import { formatMoney } from "@/lib/pricing";
import { deliverableEmail, hello } from "@/lib/notify-text";
import { siteUrl } from "@/lib/env";
import { checked, dbErrorMessage, logActivity, reportError } from "@/lib/db";
import { audit } from "@/lib/audit";
import { formatDateEs, madridYmd } from "@/lib/dates";
import { getCommissions, getInvoiceIssuer } from "@/lib/config";
import { DEFAULT_VAT_PCT, baseFromTotal, eurosToCents, issuerMissing } from "@/lib/invoices";
import { hasPermission, permissionError } from "@/lib/admin-permissions";
import { execOrgCreditLimit, execOrgTransaction, execReverseOrgTransaction, maybeRequireApproval } from "@/lib/money-ops";
import { invalid, optionalHttpUrl, optionalNumber, requiredNumber, uuid, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const LABELS = { name: "Nombre", contact_email: "Email de contacto", website: "Web", spotify_url: "Spotify", instagram_url: "Instagram", tiktok_url: "TikTok", service_pct: "Servicio (%)", member_email: "Email de la primera persona", member_name: "Nombre de la primera persona", email: "Email", full_name: "Nombre", amount_eur: "Importe", reason: "Motivo", number: "Número de factura", contract_signed_on: "Contrato firmado el" };

/** La nota interna vive en organization_private (solo admin), no en la fila que leen los miembros (#72). */
async function saveInternalNote(orgId: string, note: string | undefined) {
  const admin = createAdminClient();
  return checked("org: nota interna", await admin.from("organization_private").upsert({ org_id: orgId, internal_note: note || null }, { onConflict: "org_id" }));
}

const orgSchema = z.object({
  name: z.string().trim().min(2, "El nombre es obligatorio.").max(120),
  type: z.enum(["artist", "label", "distributor", "manager", "brand"]).default("artist"),
  spotify_url: optionalHttpUrl(300),
  instagram_url: optionalHttpUrl(300),
  tiktok_url: optionalHttpUrl(300),
  website: optionalHttpUrl(300),
  contact_email: z.union([z.literal(""), z.string().trim().email("Email no válido.")]).optional(),
  contact_phone: z.string().trim().max(40).optional(),
  fiscal_name: z.string().trim().max(200).optional(),
  fiscal_id: z.string().trim().max(40).optional(),
  fiscal_address: z.string().trim().max(300).optional(),
  // A17: con contrato firmado se puede publicar sin factura pagada (siempre con los datos fiscales).
  contract_signed_on: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")]).optional(),
  contract_ref: z.string().trim().max(200).optional(),
  internal_note: z.string().trim().max(2000).optional(),
  // Sin valor: el % por defecto de Parámetros (#175).
  service_pct: optionalNumber(z.number().min(0).max(90)),
  // Solo en la ficha (#F10): pausada = su equipo no puede operar (salvo recargar saldo), no se aceptan creadores ni se suben vídeos.
  status: z.enum(["active", "paused"]).optional(),
});

const clean = (d: z.infer<typeof orgSchema>, servicePct: number) => ({
  name: d.name,
  type: d.type,
  spotify_url: d.spotify_url || null,
  instagram_url: d.instagram_url || null,
  tiktok_url: d.tiktok_url || null,
  website: d.website || null,
  contact_email: d.contact_email || null,
  contact_phone: d.contact_phone || null,
  fiscal_name: d.fiscal_name || null,
  fiscal_id: d.fiscal_id || null,
  fiscal_address: d.fiscal_address || null,
  contract_signed_on: d.contract_signed_on || null,
  contract_ref: d.contract_ref || null,
  service_pct: servicePct,
});

const firstMemberSchema = z.object({
  member_name: z.string().trim().max(120).optional(),
  member_email: z.union([z.literal(""), z.string().trim().toLowerCase().email("El email de la primera persona no es válido.")]).optional(),
});

/**
 * Alta de organización; opcionalmente invita a la primera persona del equipo y devuelve su enlace (#169):
 * - el email se valida ANTES de crear nada;
 * - si la invitación falla después de crearla, se manda a su ficha con el error (desde el alta no se puede
 *   volver a crear la misma organización).
 */
export async function createOrganization(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const deniedManage = permissionError(s.profile, "platform.manage");
  if (deniedManage) return { error: deniedManage };
  const raw = Object.fromEntries(formData);
  const p = orgSchema.safeParse(raw);
  if (!p.success) return invalid(p.error, LABELS);
  const first = firstMemberSchema.safeParse(raw);
  if (!first.success) return invalid(first.error, LABELS);
  if (first.data.member_email) {
    const denied = permissionError(s.profile, "org.delete");
    if (denied) return { error: denied, fieldErrors: { member_email: "Sin permiso para invitar: deja el email vacío." } };
  }
  const admin = createAdminClient();
  // Aviso de duplicado: mismo nombre (sin distinguir mayúsculas) salvo que se confirme.
  if (!raw.confirm_duplicate) {
    const { data: same, error: dupError } = await admin.from("organizations").select("id").ilike("name", p.data.name.replace(/[%_]/g, "\\$&")).limit(1);
    if (dupError) return { error: dbErrorMessage(dupError) };
    if (same?.length) return { confirm: `Ya existe una organización llamada «${p.data.name}». ¿Crear otra igualmente?` };
  }
  // % de servicio por defecto: el de Parámetros (#175). Si no se puede leer la configuración, no se inventa.
  let servicePct = p.data.service_pct;
  if (servicePct == null) {
    try {
      servicePct = (await getCommissions()).artist_pct;
    } catch (e) {
      return { error: `No se pudo leer el % de servicio por defecto (${e instanceof Error ? e.message : "error"}). Escríbelo a mano.` };
    }
  } else {
    // Un % distinto del de Parámetros es una condición económica: exige «Mover dinero» (#317).
    let def: number | null = null;
    try {
      def = (await getCommissions()).artist_pct;
    } catch {
      def = null;
    }
    if (def == null || servicePct !== def) {
      const denied = permissionError(s.profile, "money.adjust");
      if (denied) return { error: denied, fieldErrors: { service_pct: "Sin permiso para fijar otra comisión: déjalo vacío para usar la de Parámetros." } };
    }
  }
  const row = clean(p.data, servicePct);
  const { data: org, error } = await admin.from("organizations").insert({ ...row, created_by: s.userId }).select("id").single();
  if (error || !org) return { error: dbErrorMessage(error, "No se pudo crear") };
  if (p.data.internal_note) await saveInternalNote(org.id, p.data.internal_note);
  await audit(s.userId, "org.create", "organization", org.id, { after: row });

  if (first.data.member_email) {
    const name = first.data.member_name || p.data.name;
    const r = await inviteMemberInternal(s.userId, org.id, first.data.member_email, name, "owner", false, hasPermission(s.profile, "access.links"));
    // La organización ya existe: a su ficha, con el error, para reintentar desde «Equipo».
    // Aviso con un código cerrado (la ficha no pinta texto libre de la URL): al reintentar desde «Equipo» se ve el motivo.
    if (r.error) reportError("createOrganization: invitación de la primera persona", new Error(r.error), { org: org.id });
    if (r.error) redirect(`/app/admin/artistas/${org.id}?aviso=invitacion-fallida`);
    // Sin «Enlaces de acceso» no se enseña el enlace: la invitación va solo por correo (#301).
    if (!r.link) redirect(`/app/admin/artistas/${org.id}?aviso=invitada-por-correo`);
    return { ok: true, link: r.link, name, email: first.data.member_email, id: org.id, info: r.mailInfo };
  }
  redirect(`/app/admin/artistas/${org.id}`);
}

export async function updateOrganization(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const deniedManage = permissionError(s.profile, "platform.manage");
  if (deniedManage) return { error: deniedManage };
  const raw = Object.fromEntries(formData);
  const id = uuid().safeParse(raw.id);
  if (!id.success) return { error: "Organización no válida." };
  const p = orgSchema.safeParse(raw);
  if (!p.success) return invalid(p.error, LABELS);
  const admin = createAdminClient();
  const { data: before, error: readError } = await admin.from("organizations").select("*").eq("id", id.data).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!before) return { error: "Organización no encontrada." };
  const row = { ...clean(p.data, p.data.service_pct ?? Number(before.service_pct)), ...(p.data.status ? { status: p.data.status } : {}) };
  // El % de servicio es lo que Ritmya cobra en cada ingreso: cambiarlo exige «Mover dinero» (#317).
  if (row.service_pct !== Number(before.service_pct)) {
    const denied = permissionError(s.profile, "money.adjust");
    if (denied) return { error: denied, fieldErrors: { service_pct: "Sin permiso para cambiar la comisión: deja el valor que tenía." } };
  }
  const { error } = await admin.from("organizations").update(row).eq("id", id.data);
  if (error) return { error: dbErrorMessage(error) };
  if (!(await saveInternalNote(id.data, p.data.internal_note))) return { error: "Datos guardados, pero no la nota interna." };
  // Qué cambió, antes → después (#158).
  await audit(s.userId, "org.update", "organization", id.data, { before: { ...before, service_pct: Number(before.service_pct) }, after: row });
  if (p.data.status && p.data.status !== before.status) await notifyOrgPause(id.data, p.data.status === "paused");
  revalidatePath(`/app/admin/artistas/${id.data}`);
  revalidatePath("/app/admin/artistas");
  revalidatePath("/app/artista", "layout");
  return { ok: true };
}

/**
 * Pausa o reactivación de una organización: aviso a su equipo (panel y correo) y a los creadores con una propuesta
 * aceptada en sus campañas abiertas. Los correos salen después de responder (no frenan el guardado).
 */
async function notifyOrgPause(orgId: string, paused: boolean) {
  const admin = createAdminClient();
  await notifyOrg(
    orgId,
    paused ? "Organización en pausa" : "Organización reactivada",
    paused
      ? "Ritmya ha puesto vuestra organización en pausa: mientras tanto no se aceptan creadores ni se aprueban vídeos, y los plazos de los creadores ya aceptados se congelan. Podéis seguir añadiendo saldo; si tenéis dudas, escribidnos."
      : "Ritmya ha reactivado vuestra organización: ya podéis volver a aceptar creadores y aprobar vídeos, y los plazos de los creadores siguen donde se quedaron.",
    "/app/artista",
    { kind: paused ? "org_paused" : "org_resumed" },
  );
  // Todas las participaciones, por páginas (con más de 1000, el resto se quedaba sin aviso).
  let apps: { creator_id: string; campaigns: unknown }[];
  try {
    apps = await fetchAll((a, b) => admin
      .from("campaign_applications")
      .select("creator_id, campaigns!inner(id, name, org_id, status)")
      .eq("status", "accepted")
      .eq("campaigns.org_id", orgId)
      .in("campaigns.status", ["approved", "active", "paused"])
      .order("id")
      .range(a, b));
  } catch (error) {
    return reportError("pausa de organización: creadores", error, { orgId });
  }
  const pairs = (apps ?? []).map((a) => ({ creator: a.creator_id, campaign: a.campaigns as unknown as { id: string; name: string } }));
  if (!pairs.length) return;
  const ids = [...new Set(pairs.map((x) => x.creator))];
  const text = paused
    ? "La organización de esta campaña está en pausa: tus plazos se congelan hasta que se reactive y no pierdes tu plaza. Te avisaremos cuando vuelva a estar en marcha."
    : "La organización de esta campaña vuelve a estar en marcha: tus plazos siguen contando desde donde se quedaron.";
  after(async () => {
    const [{ data: users, error: uErr }, { data: cs }] = await Promise.all([admin.rpc("auth_users_by_ids", { p_ids: ids }), admin.from("creators").select("user_id, display_name").in("user_id", ids)]);
    if (uErr) return reportError("pausa de organización: emails", uErr, { orgId });
    const emails = new Map((users ?? []).map((u) => [u.id, deliverableEmail(u.email)]));
    const names = new Map((cs ?? []).map((c) => [c.user_id, c.display_name ?? "creador"]));
    const mails = pairs.flatMap((x) => {
      const to = emails.get(x.creator);
      return to ? [campaignStatusMail(to, names.get(x.creator) ?? "creador", x.campaign.name, text, `${siteUrl()}/app/creador/campanas`)] : [];
    });
    const r = await sendEmails(mails, { org_id: orgId });
    if (r.failed) await logActivity(null, "email.failed", "email", `org:${orgId}`, { errors: r.errors });
  });
}

/**
 * Borrar una organización (siempre se puede pedir, reunión del 10/11/2026). Sin nada dentro se borra directamente.
 * Si tiene campañas, eventos, equipo o dinero, la primera llamada explica qué (`confirm`, `force`) y la segunda
 * (`force`) lo resuelve: cancela y borra sus campañas (forceRemoveCampaign), cancela sus eventos y quita a su equipo
 * (con aviso por email, como removeMember). Si tiene movimientos, facturas o pagos (RESTRICT, #19) no se puede
 * borrar: hay que conservarlos 6 años (Código de Comercio art. 30), así que queda «dada de baja»: pausada, sin equipo,
 * sin datos de contacto ni redes, con «(dada de baja)» en el nombre y sus datos fiscales para las facturas.
 * Guarda una copia en el registro (#158).
 */
export async function deleteOrganization(id: string, force = false): Promise<ActionState & { force?: boolean }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { error: denied };
  if (!uuid().safeParse(id).success) return { error: "Organización no válida." };
  const admin = createAdminClient();
  const { ORG_GONE_SUFFIX, closeOrgEvents, describeOrgPending, forceRemoveCampaign, orgForceEffect, orgPending, removeWholeTeam } = await import("@/lib/admin-deletion");
  const [pend, { data: org, error: e1 }, { data: members, error: e2 }] = await Promise.all([
    orgPending(id),
    admin.from("organizations").select("*").eq("id", id).maybeSingle(),
    admin.from("organization_members").select("email, role, status").eq("org_id", id),
  ]);
  // Si un recuento falla no se sabe qué tiene: no se borra (#348).
  if (!pend.ok) return { error: pend.error };
  if (e1 || e2) return { error: dbErrorMessage(e1 ?? e2) };
  const p = pend.p;
  if (!org || !p) return { error: "Organización no encontrada." };
  const gone = org.name.endsWith(ORG_GONE_SUFFIX);
  if (gone && !p.members && !p.openCampaigns && !p.openEvents.length) return { error: "Ya está dada de baja. No se puede borrar del todo: sus movimientos y facturas hay que conservarlos por ley." };
  const what = describeOrgPending(p);
  if (what && !force) return { force: true, confirm: `Tiene ${what}. ${orgForceEffect(p)}` };

  const actor = { id: s.userId, name: s.profile.full_name || "Ritmya", email: s.email };
  const snapshot = { name: org.name, type: org.type, status: org.status, contact_email: org.contact_email, contact_phone: org.contact_phone, website: org.website, spotify_url: org.spotify_url, instagram_url: org.instagram_url, tiktok_url: org.tiktok_url, fiscal_name: org.fiscal_name, fiscal_id: org.fiscal_id, service_pct: Number(org.service_pct), created_at: org.created_at, members: members ?? [], balance_cents: p.balanceCents };
  const notes: string[] = [];

  // 1. Campañas: se cancelan (avisos a creadores) y se borran; las que tienen dinero quedan canceladas.
  const kept: string[] = [];
  for (const c of p.campaigns) {
    const r = await forceRemoveCampaign(actor, c.id, "La organización ya no trabaja con Ritmya.");
    if (!r.ok) return { error: `Campaña «${c.name}»: ${r.error} No se ha borrado la organización; lo anterior ya está hecho.` };
    if (r.mode !== "deleted") kept.push(c.name);
  }
  // 2. Eventos abiertos: se cancelan (o se cierran si ya se celebraron).
  if (p.openEvents.length) {
    const errs = await closeOrgEvents(s.userId, p.openEvents, "La organización ya no trabaja con Ritmya.");
    if (errs.length) notes.push(`No se han podido cerrar ${errs.length} evento(s): ${errs.join(" ")}`);
  }
  // 3. Equipo: fuera todos, con aviso.
  const team = await removeWholeTeam(id, org.name.replace(ORG_GONE_SUFFIX, ""));
  if (!team.ok) return { error: `${team.error} No se ha borrado la organización; lo anterior ya está hecho.` };
  if (team.mailFailed.length) notes.push(team.mailFailed.join(" "));

  // 4. Sin dinero ni campañas que conservar: se borra (eventos, avisos y bloqueos caen en cascada).
  if (!p.hasMoney && !kept.length) {
    const { error } = await admin.from("organizations").delete().eq("id", id);
    if (!error) {
      await audit(s.userId, "org.delete", "organization", id, { forced: force, pending: what || null, snapshot });
      revalidatePath("/app/admin/artistas");
      revalidatePath("/app/admin/campanas");
      redirect("/app/admin/artistas");
    }
    reportError("borrar organización", error, { orgId: id });
  }

  // 5. Con historial de dinero: «dada de baja». Se quedan el nombre (con la marca) y los datos fiscales de las facturas.
  const { error: ue } = await admin
    .from("organizations")
    .update({ name: gone ? org.name : `${org.name}${ORG_GONE_SUFFIX}`.slice(0, 200), status: "paused", contact_email: null, contact_phone: null, website: null, spotify_url: null, instagram_url: null, tiktok_url: null })
    .eq("id", id);
  if (ue) return { error: dbErrorMessage(ue) };
  const day = new Date().toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" });
  const { data: priv } = await admin.from("organization_private").select("internal_note").eq("org_id", id).maybeSingle();
  await saveInternalNote(id, [`Dada de baja el ${day} desde el admin. Se conservan sus movimientos y facturas por obligación contable.`, priv?.internal_note].filter(Boolean).join("\n\n").slice(0, 2000));
  await audit(s.userId, "org.delete_kept", "organization", id, { forced: force, pending: what || null, kept_campaigns: kept, snapshot });
  revalidatePath("/app/admin/artistas", "layout");
  revalidatePath("/app/admin/campanas");
  revalidatePath("/app/artista", "layout");
  const why = [p.transactions ? "movimientos" : "", p.invoices ? "facturas" : "", p.paymentOrders ? "pagos con tarjeta" : "", kept.length ? "campañas con pagos o cargos" : ""].filter(Boolean).join(", ");
  return {
    ok: true,
    info: [
      `Organización dada de baja: pausada, sin equipo y sin datos de contacto. No se puede borrar del todo porque tiene ${why}, que hay que conservar 6 años por ley; se conservan también sus datos fiscales.`,
      kept.length ? `Quedan canceladas con su historial: ${kept.map((n) => `«${n}»`).join(", ")}.` : "",
      p.balanceCents > 0 ? `Le quedan ${formatMoney(p.balanceCents)} de saldo: devuélveselos si los piden (Dinero de su ficha).` : p.balanceCents < 0 ? `Debe ${formatMoney(-p.balanceCents)}.` : "",
      ...notes,
    ].filter(Boolean).join(" "),
  };
}

/* ---------- Equipo ---------- */
/**
 * Añade a una persona al equipo de una organización (#301): el enlace de acceso solo se devuelve a quien tiene el
 * permiso «Enlaces de acceso»; si no, se envía por correo a la persona. Si el email ya tenía cuenta (por ejemplo,
 * de otra organización), se le avisa siempre por correo de que tiene acceso a esta.
 */
async function inviteMemberInternal(actorId: string, orgId: string, emailRaw: string, fullName: string, role: "owner" | "member", sendMailRequested: boolean, canSeeLink: boolean, canReviewVideos = false): Promise<{ link?: string; error?: string; mailInfo?: string }> {
  const admin = createAdminClient();
  const email = emailRaw.trim().toLowerCase();
  let userId: string;
  let existed = false;
  try {
    // Una cuenta existente nunca cambia de rol: un creador o un admin no se convierten en artista.
    const r = await createUserAsAdmin({ email, fullName, role: "artist", invite: false });
    if (r.existed && r.role === "creator") return { error: "Ese email ya tiene una cuenta de creador. Usa otro email para el equipo." };
    if (r.existed && r.role === "admin") return { error: "Ese email es de un administrador. Usa otro email para el equipo." };
    userId = r.userId;
    existed = r.existed;
    const finalRole = await ensureProfile(userId, "artist", fullName, { created: !r.existed });
    if (finalRole !== "artist") return { error: "Ese email ya tiene una cuenta que no es de artista. Usa otro email para el equipo." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }

  // Una fila por persona y organización (único org_id + user_id): si ya estaba con otra fila (p. ej. con el email
  // anterior a un cambio), se reutiliza esa en vez de chocar con el único al insertar otra por email.
  // Permiso de aprobar vídeos (S3-4): solo para un miembro; el responsable siempre puede.
  const member = { org_id: orgId, user_id: userId, email, full_name: fullName, role, can_review_videos: role === "member" && canReviewVideos, status: "active" as const, invited_by: actorId, joined_at: new Date().toISOString() };
  const { data: byUser, error: byUserError } = await admin.from("organization_members").select("id").eq("org_id", orgId).eq("user_id", userId).maybeSingle();
  if (byUserError) return { error: dbErrorMessage(byUserError) };
  let error;
  if (byUser) {
    // Otra fila con este email (sin cuenta o de la misma persona) sobra.
    await admin.from("organization_members").delete().eq("org_id", orgId).eq("email", email).neq("id", byUser.id).or(`user_id.is.null,user_id.eq.${userId}`);
    ({ error } = await admin.from("organization_members").update(member).eq("id", byUser.id));
  } else {
    ({ error } = await admin.from("organization_members").upsert(member, { onConflict: "org_id,email" }));
  }
  if (error) return { error: dbErrorMessage(error) };
  const sendMail = sendMailRequested || !canSeeLink || existed;
  await audit(actorId, "org.invite", "organization", orgId, { email, role, can_review_videos: role === "member" && canReviewVideos, user_id: userId, existing_account: existed, link_shown: canSeeLink, mail: sendMail });

  let link: string;
  try {
    link = await accessLinkFor(email, "/app/artista", actorId);
  } catch (e) {
    return { error: `Miembro añadido, pero no se pudo generar el enlace: ${e instanceof Error ? e.message : "error"}` };
  }
  let info: string | undefined;
  if (sendMail) {
    const { data: org } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
    const intro = existed
      ? `Hola ${fullName}, tu cuenta de Ritmya ahora también tiene acceso al panel de ${org?.name ?? "otra organización"}. Si no lo esperabas, escríbenos.`
      : `Hola ${fullName}, te hemos dado acceso al panel de ${org?.name ?? "tu organización"} en Ritmya. Desde ahí verás las campañas, podrás aprobarlas y seguir los vídeos de los creadores.`;
    const r = await sendEmail(simpleMail(email, `Tu acceso a Ritmya (${org?.name ?? "tu organización"})`, `${intro} Entra con el botón de abajo (enlace de un solo uso, caduca en 1 hora).`, { label: "Entrar en mi panel", href: link }, "org.invite"), { org_id: orgId });
    info = `${existed ? "Ya tenía cuenta: le hemos dado acceso a esta organización. " : ""}${mailInfo(r, email)}`;
  }
  return { link: canSeeLink ? link : undefined, mailInfo: info };
}

export async function inviteMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) {
    await audit(s.userId, "org.invite_denied", "organization", String(formData.get("org_id") ?? ""), { email: String(formData.get("email") ?? "") });
    return { error: denied };
  }
  const p = z.object({ org_id: uuid(), full_name: z.string().trim().min(2, "Escribe el nombre de la persona.").max(120), email: z.string().trim().email("Email no válido."), role: z.enum(["owner", "member"]).default("member"), send_mail: z.string().optional(), can_review_videos: z.string().optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const r = await inviteMemberInternal(s.userId, p.data.org_id, p.data.email, p.data.full_name, p.data.role, !!p.data.send_mail, hasPermission(s.profile, "access.links"), !!p.data.can_review_videos);
  if (r.error) return { error: r.error };
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true, link: r.link, name: p.data.full_name, email: p.data.email, info: r.link ? r.mailInfo : `${p.data.full_name} añadido al equipo. ${r.mailInfo ?? ""}`.trim() };
}

/** Enlace de acceso para una persona del equipo (de esa organización). Queda registrado en accessLinkFor. */
export async function memberAccessLink(memberId: string, orgId: string): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "access.links");
  if (denied) return { ok: false, error: denied };
  if (!uuid().safeParse(memberId).success || !uuid().safeParse(orgId).success) return { ok: false, error: "No encontrado" };
  const admin = createAdminClient();
  const { data: m, error } = await admin.from("organization_members").select("email").eq("id", memberId).eq("org_id", orgId).neq("status", "removed").maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!m) return { ok: false, error: "No encontrado" };
  try {
    return { ok: true, link: await accessLinkFor(m.email, "/app/artista", s.userId) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}

/** Quita a una persona del equipo (de ESA organización) y le avisa por correo (#157, #158, #266). */
export async function removeMember(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { error: denied };
  const p = z.object({ member_id: uuid(), org_id: uuid() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data: m, error: readError } = await admin.from("organization_members").select("email, full_name, role, status").eq("id", p.data.member_id).eq("org_id", p.data.org_id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!m || m.status === "removed") return { error: "Esa persona no está en el equipo de esta organización." };
  const { error } = await admin.from("organization_members").update({ status: "removed" }).eq("id", p.data.member_id).eq("org_id", p.data.org_id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "org.member_removed", "organization", p.data.org_id, { member_id: p.data.member_id, snapshot: { email: m.email, full_name: m.full_name, role: m.role } });
  const { data: org } = await admin.from("organizations").select("name").eq("id", p.data.org_id).maybeSingle();
  const r = await sendEmail(memberRemovedMail(m.email, m.full_name ?? "", org?.name ?? "la organización"), { org_id: p.data.org_id });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  return { ok: true, info: mailInfo(r, m.email) };
}

/**
 * Cambia el rol de una persona del equipo (Responsable ↔ Miembro). Mismo permiso que invitar y quitar
 * («Organizaciones y equipos»). El trigger org_members_keep_owner impide dejar la organización sin responsable.
 */
export async function setMemberRole(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { error: denied };
  const p = z.object({ member_id: uuid(), org_id: uuid(), role: z.enum(["owner", "member"]) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data: m, error: readError } = await admin.from("organization_members").select("email, full_name, role, status").eq("id", p.data.member_id).eq("org_id", p.data.org_id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!m || m.status === "removed") return { error: "Esa persona no está en el equipo de esta organización." };
  if (m.role === p.data.role) return { ok: true };
  const { error } = await admin.from("organization_members").update({ role: p.data.role }).eq("id", p.data.member_id).eq("org_id", p.data.org_id);
  if (error) return { error: error.hint === "last_owner" ? "La organización tiene que tener al menos un responsable: nombra otro antes." : dbErrorMessage(error) };
  await audit(s.userId, "org.member_role", "organization", p.data.org_id, { member_id: p.data.member_id, email: m.email, before: { role: m.role }, after: { role: p.data.role } });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: p.data.role === "owner" ? `${m.full_name || m.email} ahora es responsable.` : `${m.full_name || m.email} ahora es miembro.` };
}

/**
 * Activa o quita a un miembro el permiso de aprobar vídeos de su organización (S3-4): aprobar, pedir cambios o
 * rechazar borradores y decidir publicaciones, que paga al creador con la bolsa. El responsable siempre puede.
 * Mismo permiso de admin que cambiar el rol («Organizaciones y equipos»).
 */
export async function setMemberVideoPermission(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { error: denied };
  const p = z.object({ member_id: uuid(), org_id: uuid(), can_review_videos: z.enum(["0", "1"]) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const next = p.data.can_review_videos === "1";
  const admin = createAdminClient();
  const { data: m, error: readError } = await admin.from("organization_members").select("email, full_name, role, status, can_review_videos").eq("id", p.data.member_id).eq("org_id", p.data.org_id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!m || m.status === "removed") return { error: "Esa persona no está en el equipo de esta organización." };
  if (m.role === "owner") return { error: "El responsable siempre puede aprobar vídeos." };
  if (m.can_review_videos === next) return { ok: true };
  const { error } = await admin.from("organization_members").update({ can_review_videos: next }).eq("id", p.data.member_id).eq("org_id", p.data.org_id);
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, "org.member_video_permission", "organization", p.data.org_id, { member_id: p.data.member_id, email: m.email, before: { can_review_videos: m.can_review_videos }, after: { can_review_videos: next } });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: next ? `${m.full_name || m.email} ya puede aprobar vídeos.` : `${m.full_name || m.email} ya no puede aprobar vídeos.` };
}

/* ---------- Saldo de la organización ---------- */
/**
 * Ingreso (con su % de servicio), devolución o ajuste: función transaccional org_transaction. El signo se valida;
 * `request_id` evita duplicados; por encima del umbral, doble aprobación (#264).
 */
export async function addOrgTransaction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z
    .object({
      org_id: uuid(),
      kind: z.enum(["deposit", "adjustment", "refund"]),
      amount_eur: requiredNumber(z.number().min(-1_000_000).max(1_000_000)),
      reason: z.string().trim().min(3, "Escribe el motivo: lo verá la organización.").max(300),
      service_pct: optionalNumber(z.number().min(0).max(90)),
      request_id: uuid().optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const d = p.data;
  const cents = Math.round(d.amount_eur * 100);
  if (!cents) return { error: "El importe no puede ser 0.", fieldErrors: { amount_eur: "No puede ser 0." } };
  // El ingreso usa siempre el % de servicio de la organización (service_pct: null → org_transaction toma el suyo).
  const input = { org_id: d.org_id, kind: d.kind, cents, reason: d.reason, service_pct: null, request_id: d.request_id ?? null };
  const { data: org } = await createAdminClient().from("organizations").select("name").eq("id", d.org_id).maybeSingle();
  const pending = await maybeRequireApproval(s.userId, "org_transaction", cents, input, `${d.kind === "deposit" ? "Ingreso" : d.kind === "refund" ? "Devolución" : "Ajuste"} de ${formatMoney(cents)} a ${org?.name ?? "la organización"} (${d.reason})`, d.request_id);
  if (pending) return pending;
  return execOrgTransaction(s.userId, input);
}

/** Anula un ingreso, devolución o ajuste con un contra-asiento (también su comisión). No se borra nada. */
export async function reverseOrgTransaction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), org_id: uuid(), reason: z.string().trim().min(3, "Escribe el motivo de la anulación.").max(300) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const admin = createAdminClient();
  const { data: tx, error: readError } = await admin.from("org_transactions").select("org_id, amount_cents, kind, reason").eq("id", p.data.id).maybeSingle();
  if (readError) return { error: dbErrorMessage(readError) };
  if (!tx || tx.org_id !== p.data.org_id) return { error: "Movimiento no encontrado." };
  // Anular mueve el mismo importe que el movimiento: por encima del umbral, doble aprobación (#318).
  const input = { id: p.data.id, org_id: p.data.org_id, reason: p.data.reason };
  const { data: org } = await admin.from("organizations").select("name").eq("id", p.data.org_id).maybeSingle();
  const pending = await maybeRequireApproval(s.userId, "org_tx_reverse", tx.amount_cents, input, `Anular «${tx.reason ?? tx.kind}» (${formatMoney(tx.amount_cents)}) de ${org?.name ?? "la organización"}: ${p.data.reason}`);
  if (pending) return pending;
  return execReverseOrgTransaction(s.userId, input);
}

/**
 * Crédito permitido (#316): saldo negativo que la organización puede alcanzar al pagar vídeos y bonus (p. ej. al
 * forzar una ampliación de bolsa sin ingreso). Exige «Mover dinero»; por encima del umbral, doble aprobación.
 */
export async function setOrgCreditLimit(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z.object({ org_id: uuid(), credit_eur: optionalNumber(z.number().min(0, "No puede ser negativo.").max(1_000_000)) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { credit_eur: "Crédito permitido" });
  const cents = Math.round((p.data.credit_eur ?? 0) * 100);
  const admin = createAdminClient();
  const { data: org, error } = await admin.from("organizations").select("name, credit_limit_cents").eq("id", p.data.org_id).maybeSingle();
  if (error) return { error: dbErrorMessage(error) };
  if (!org) return { error: "Organización no encontrada." };
  if (org.credit_limit_cents === cents) return { ok: true, info: "Sin cambios." };
  const input = { org_id: p.data.org_id, cents };
  // Lo que cuenta es el riesgo: subirlo se compara con el umbral por el crédito nuevo; bajarlo no necesita a nadie más.
  const pending = await maybeRequireApproval(s.userId, "org_credit", cents > org.credit_limit_cents ? cents : 0, input, `Crédito permitido de ${org.name}: ${formatMoney(org.credit_limit_cents)} → ${formatMoney(cents)}`);
  if (pending) return pending;
  return execOrgCreditLimit(s.userId, input);
}

/* ---------- Facturas a la organización ---------- */
/**
 * Registra una factura emitida. El número es único en toda la plataforma (numeración correlativa, RD 1619/2012).
 * Avisa a todo el equipo en paralelo y dice a cuántos llegó (#172).
 */
export async function registerOrgInvoice(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z
    .object({
      org_id: uuid(),
      number: z.string().trim().min(1, "Escribe el número de factura.").max(60),
      concept: z.string().trim().max(200).optional(),
      amount_eur: requiredNumber(z.number().min(0).max(1_000_000)),
      issued_at: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")]).optional(),
      file_path: z.string().min(5, "Sube el PDF de la factura.").max(300),
      status: z.enum(["pending", "paid"]).default("pending"),
      deposit_id: z.union([z.literal(""), uuid()]).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const d = p.data;
  if (!d.file_path.startsWith(`orgs/${d.org_id}/facturas/`)) return { error: "Archivo no válido" };
  const admin = createAdminClient();
  if (d.deposit_id) {
    const { data: dep } = await admin.from("org_transactions").select("org_id, kind").eq("id", d.deposit_id).maybeSingle();
    if (!dep || dep.org_id !== d.org_id || dep.kind !== "deposit") return { error: "El ingreso elegido no es de esta organización." };
  }
  const cents = Math.round(d.amount_eur * 100);
  const { data: inv, error } = await admin.from("org_invoices").insert({ org_id: d.org_id, number: d.number, concept: d.concept || null, amount_cents: cents, total_cents: cents, file_path: d.file_path, issued_at: d.issued_at || madridYmd(new Date()), status: d.status, deposit_id: d.deposit_id || null, created_by: s.userId }).select("id").single();
  if (error) return { error: error.code === "23505" ? `Ya existe una factura con el número ${d.number}. Cada número se usa una sola vez.` : dbErrorMessage(error), fieldErrors: error.code === "23505" ? { number: "Número ya usado." } : undefined };
  await audit(s.userId, "org.invoice", "organization", d.org_id, { invoice: inv.id, number: d.number, cents, status: d.status, deposit_id: d.deposit_id || null });
  const [{ data: members }, { data: org }] = await Promise.all([
    admin.from("organization_members").select("email, full_name").eq("org_id", d.org_id).eq("status", "active"),
    admin.from("organizations").select("name").eq("id", d.org_id).maybeSingle(),
  ]);
  const sent = await sendEmails(
    (members ?? []).map((m) => simpleMail(m.email, `Nueva factura ${d.number} de Ritmya`, hello(m.full_name, `hemos subido la factura ${d.number} (${formatMoney(cents)}) de ${org?.name ?? "tu organización"}. Puedes descargarla desde Saldo y facturas.`), { label: "Ver facturas", href: `${siteUrl()}/app/artista/dinero?org=${d.org_id}` }, "org.invoice")),
    { org_id: d.org_id },
  );
  // Aviso en el panel (y con él, el push de la app): el correo ya ha salido arriba.
  await notifyOrg(d.org_id, `Nueva factura ${d.number}`, `Hemos subido la factura ${d.number} (${formatMoney(cents)}). Puedes descargarla desde Saldo y facturas.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "invoice", email: false });
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/admin/dinero/facturas");
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: `Factura guardada. ${mailsInfo(sent, "persona(s) del equipo")}` };
}

/**
 * Emite una factura generada por la plataforma (PDF al descargarla): concepto y base imponible; el IVA (21 %) y el
 * total los calcula issue_org_invoice, que también le da el siguiente número de la serie del año («2026-R01»…) y
 * copia los datos fiscales del emisor (Admin → Parámetros) y de la organización. Avisa al equipo como las subidas.
 */
export async function issueOrgInvoice(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z
    .object({
      org_id: uuid(),
      concept: z.string().trim().min(3, "Escribe el concepto de la factura.").max(200),
      base_eur: z.string().trim().min(1, "Escribe la base imponible."),
      issued_at: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")]).optional(),
      status: z.enum(["pending", "paid"]).default("pending"),
      deposit_id: z.union([z.literal(""), uuid()]).optional(),
      amount_mode: z.enum(["base", "total"]).default("base"),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { ...LABELS, concept: "Concepto", base_eur: "Base imponible" });
  const d = p.data;
  // «total»: lo escrito ya lleva el IVA (lo que ha pagado el artista); la base sale de ahí.
  const written = eurosToCents(d.base_eur);
  const base = written != null && written > 0 && d.amount_mode === "total" ? baseFromTotal(written, DEFAULT_VAT_PCT) : written;
  if (base == null || base <= 0 || base > 100_000_000) return { error: "Revisa la base imponible.", fieldErrors: { base_eur: "Escribe un importe mayor que 0 (p. ej. 1.000,00)." } };
  const issuer = await getInvoiceIssuer();
  const missing = issuerMissing(issuer);
  if (missing) return { error: missing };
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("issue_org_invoice", {
    p_org: d.org_id,
    p_concept: d.concept,
    p_base_cents: base,
    p_vat_pct: DEFAULT_VAT_PCT,
    // Copia del emisor (con sus datos bancarios) tal cual se guarda en la factura.
    p_issuer: JSON.parse(JSON.stringify(issuer)) as Json,
    p_issued_at: d.issued_at || madridYmd(new Date()),
    p_status: d.status,
    p_deposit: d.deposit_id || undefined,
    p_actor: s.userId,
  });
  if (error) return { error: error.code === "22023" || error.code === "P0002" ? error.message : dbErrorMessage(error) };
  const inv = data as { id: string; number: string; total_cents: number; vat_cents: number };
  await audit(s.userId, "org.invoice_issued", "organization", d.org_id, { invoice: inv.id, number: inv.number, base_cents: base, vat_cents: inv.vat_cents, total_cents: inv.total_cents, status: d.status, deposit_id: d.deposit_id || null });
  const [{ data: members }, { data: org }] = await Promise.all([
    admin.from("organization_members").select("email, full_name").eq("org_id", d.org_id).eq("status", "active"),
    admin.from("organizations").select("name").eq("id", d.org_id).maybeSingle(),
  ]);
  const sent = await sendEmails(
    (members ?? []).map((m) => simpleMail(m.email, `Nueva factura ${inv.number} de Ritmya`, hello(m.full_name, `hemos emitido la factura ${inv.number} (${formatMoney(inv.total_cents)}, IVA incluido) de ${org?.name ?? "tu organización"}. Puedes descargarla desde Saldo y facturas.`), { label: "Ver facturas", href: `${siteUrl()}/app/artista/dinero?org=${d.org_id}` }, "org.invoice")),
    { org_id: d.org_id },
  );
  await notifyOrg(d.org_id, `Nueva factura ${inv.number}`, `Hemos emitido la factura ${inv.number} (${formatMoney(inv.total_cents)}, IVA incluido). Puedes descargarla desde Saldo y facturas.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "invoice", email: false });
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/admin/dinero/facturas");
  revalidatePath("/app/artista", "layout");
  return { ok: true, id: inv.id, info: `Factura ${inv.number} emitida (${formatMoney(inv.total_cents)}). ${mailsInfo(sent, "persona(s) del equipo")}` };
}

/**
 * Lo que necesita el formulario de emitir/subir factura fuera de la ficha (Dinero → Facturas): los ingresos de la
 * organización para enlazarlos y qué falta para poder emitir (datos del emisor o NIF/dirección de la organización).
 */
export async function orgInvoiceContext(orgId: string): Promise<{ ok: true; deposits: { id: string; label: string }[]; blocked: string | null } | { ok: false; error: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { ok: false, error: denied };
  if (!uuid().safeParse(orgId).success) return { ok: false, error: "Organización no válida." };
  const admin = createAdminClient();
  const [{ data: org }, { data: deps, error }, { data: reversals }, issuer] = await Promise.all([
    admin.from("organizations").select("fiscal_id, fiscal_address").eq("id", orgId).maybeSingle(),
    admin.from("org_transactions").select("id, amount_cents, created_at, reason").eq("org_id", orgId).eq("kind", "deposit").order("created_at", { ascending: false }).limit(100),
    admin.from("org_transactions").select("reversal_of").eq("org_id", orgId).not("reversal_of", "is", null),
    getInvoiceIssuer(),
  ]);
  if (!org) return { ok: false, error: "Organización no encontrada." };
  if (error) return { ok: false, error: dbErrorMessage(error) };
  const reversed = new Set((reversals ?? []).map((t) => t.reversal_of));
  const deposits = (deps ?? []).filter((t) => !reversed.has(t.id)).map((t) => ({ id: t.id, label: `${formatDateEs(t.created_at)} · ${formatMoney(t.amount_cents)}${t.reason ? ` · ${t.reason.slice(0, 40)}` : ""}` }));
  const blocked = issuerMissing(issuer) ?? (!org.fiscal_id?.trim() || !org.fiscal_address?.trim() ? "Faltan los datos fiscales de la organización (NIF y dirección): complétalos en su ficha antes de emitir una factura." : null);
  return { ok: true, deposits, blocked };
}

/**
 * Factura rectificativa (RD 1619/2012, art. 15): cuando hay que devolver lo facturado (p. ej. una organización se va y
 * se le reembolsa), se emite una factura con importes en negativo que cita la original y el motivo. Total (lo que
 * queda por rectificar) o parcial (un total con IVA). La devolución del dinero se registra aparte, en «Saldo».
 */
export async function rectifyOrgInvoice(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z
    .object({
      id: uuid(),
      org_id: uuid(),
      reason: z.string().trim().min(3, "Escribe el motivo de la rectificación.").max(300),
      mode: z.enum(["full", "partial"]).default("full"),
      total_eur: z.string().trim().max(30).optional(),
      issued_at: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha no válida.")]).optional(),
    })
    .safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, { ...LABELS, reason: "Motivo", total_eur: "Importe" });
  const d = p.data;
  const admin = createAdminClient();
  const [{ data: inv }, { data: prevRects }] = await Promise.all([
    admin.from("org_invoices").select("org_id, number, status, base_cents, vat_pct, total_cents, rectifies_id").eq("id", d.id).maybeSingle(),
    admin.from("org_invoices").select("total_cents").eq("rectifies_id", d.id).neq("status", "void"),
  ]);
  if (!inv || inv.org_id !== d.org_id) return { error: "Factura no encontrada." };
  if (inv.rectifies_id) return { error: "Una factura rectificativa no se puede rectificar." };
  if (inv.status === "void") return { error: "La factura está anulada: no hay nada que rectificar." };
  const done = -(prevRects ?? []).reduce((a, r) => a + Number(r.total_cents), 0);
  const remaining = Number(inv.total_cents) - done;
  if (remaining <= 0) return { error: `La factura ${inv.number} ya está rectificada entera.` };
  const vatPct = Number(inv.vat_pct);
  let base: number;
  if (d.mode === "full") {
    base = done === 0 && inv.base_cents != null ? Number(inv.base_cents) : baseFromTotal(remaining, vatPct);
  } else {
    const total = eurosToCents(d.total_eur ?? "");
    if (total == null || total <= 0) return { error: "Revisa el importe.", fieldErrors: { total_eur: "Escribe un importe mayor que 0 (IVA incluido)." } };
    if (total > remaining) return { error: `Como mucho ${formatMoney(remaining)}: es lo que queda por rectificar de la factura ${inv.number}.`, fieldErrors: { total_eur: `Máximo ${formatMoney(remaining)}.` } };
    base = baseFromTotal(total, vatPct);
  }
  if (base <= 0) return { error: "El importe es demasiado pequeño para rectificar." };
  const issuer = await getInvoiceIssuer();
  const missing = issuerMissing(issuer);
  if (missing) return { error: missing };
  const { data, error } = await admin.rpc("rectify_org_invoice", {
    p_invoice: d.id,
    p_base_cents: base,
    p_reason: d.reason,
    p_issuer: JSON.parse(JSON.stringify(issuer)) as Json,
    p_issued_at: d.issued_at || madridYmd(new Date()),
    p_actor: s.userId,
  });
  if (error) return { error: error.code === "22023" || error.code === "P0002" ? error.message : dbErrorMessage(error) };
  const r = data as { id: string; number: string; total_cents: number; base_cents: number; vat_cents: number; remaining_cents: number };
  await audit(s.userId, "org.invoice_rectified", "organization", d.org_id, { invoice: r.id, number: r.number, rectifies: d.id, rectifies_number: inv.number, base_cents: r.base_cents, vat_cents: r.vat_cents, total_cents: r.total_cents, reason: d.reason });
  const [{ data: members }, { data: org }] = await Promise.all([
    admin.from("organization_members").select("email, full_name").eq("org_id", d.org_id).eq("status", "active"),
    admin.from("organizations").select("name").eq("id", d.org_id).maybeSingle(),
  ]);
  const amount = formatMoney(-r.total_cents);
  const sent = await sendEmails(
    (members ?? []).map((m) => simpleMail(m.email, `Factura rectificativa ${r.number} de Ritmya`, hello(m.full_name, `hemos emitido la factura rectificativa ${r.number}, que rectifica la factura ${inv.number} por ${amount} (IVA incluido), de ${org?.name ?? "tu organización"}. Puedes descargarla desde Saldo y facturas.`), { label: "Ver facturas", href: `${siteUrl()}/app/artista/dinero?org=${d.org_id}` }, "org.invoice")),
    { org_id: d.org_id },
  );
  await notifyOrg(d.org_id, `Factura rectificativa ${r.number}`, `Rectifica la factura ${inv.number} por ${amount} (IVA incluido). Puedes descargarla desde Saldo y facturas.`, `/app/artista/dinero?org=${d.org_id}`, { kind: "invoice", email: false });
  revalidatePath(`/app/admin/artistas/${d.org_id}`);
  revalidatePath("/app/admin/dinero/facturas");
  revalidatePath("/app/artista", "layout");
  return {
    ok: true,
    id: r.id,
    info: `Rectificativa ${r.number} emitida (−${amount}).${r.remaining_cents > 0 ? ` Quedan ${formatMoney(r.remaining_cents)} de la ${inv.number} sin rectificar.` : ""} Si devuelves el dinero, regístralo como devolución en «Saldo». ${mailsInfo(sent, "persona(s) del equipo")}`,
  };
}

/** Marca una factura como pagada o pendiente (de ESA organización). Al marcarla pagada se puede enlazar con su ingreso. */
export async function setOrgInvoiceStatus(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), org_id: uuid(), status: z.enum(["pending", "paid"]), deposit_id: z.union([z.literal(""), uuid()]).optional() }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error);
  const admin = createAdminClient();
  const { data: inv } = await admin.from("org_invoices").select("org_id, status, deposit_id, number, rectifies_id").eq("id", p.data.id).maybeSingle();
  if (!inv || inv.org_id !== p.data.org_id) return { error: "Factura no encontrada." };
  if (inv.status === "void") return { error: "La factura está anulada." };
  if (inv.rectifies_id) return { error: "Una rectificativa no se cobra: no tiene estado de pago." };
  if (p.data.deposit_id) {
    const { data: dep } = await admin.from("org_transactions").select("org_id, kind").eq("id", p.data.deposit_id).maybeSingle();
    if (!dep || dep.org_id !== p.data.org_id || dep.kind !== "deposit") return { error: "El ingreso elegido no es de esta organización." };
  }
  const deposit = p.data.status === "paid" ? p.data.deposit_id || inv.deposit_id : inv.deposit_id;
  const { error } = await admin.from("org_invoices").update({ status: p.data.status, deposit_id: deposit ?? null }).eq("id", p.data.id).eq("org_id", p.data.org_id).neq("status", "void");
  if (error) return { error: dbErrorMessage(error) };
  await audit(s.userId, `org.invoice_${p.data.status}`, "organization", p.data.org_id, { invoice: p.data.id, number: inv.number, before: { status: inv.status, deposit_id: inv.deposit_id }, after: { status: p.data.status, deposit_id: deposit ?? null } });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: p.data.status !== "paid" ? undefined : deposit ? `Factura ${inv.number} marcada como pagada y enlazada al ingreso.` : "Marcada como pagada. Recuerda registrar el ingreso en «Saldo» para que cuente en el saldo de la organización." };
}

/** Anula una factura emitida (no se borra: se conserva el PDF y queda como anulada, con motivo). */
export async function voidOrgInvoice(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "money.adjust");
  if (denied) return { error: denied };
  const p = z.object({ id: uuid(), org_id: uuid(), reason: z.string().trim().min(3, "Escribe el motivo de la anulación.").max(300) }).safeParse(Object.fromEntries(formData));
  if (!p.success) return invalid(p.error, LABELS);
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("org_invoices")
    .update({ status: "void", voided_at: new Date().toISOString(), void_reason: p.data.reason })
    .eq("id", p.data.id)
    .eq("org_id", p.data.org_id)
    .neq("status", "void")
    .select("number, amount_cents");
  if (error) return { error: error.code === "22023" ? error.message : dbErrorMessage(error) };
  if (!rows?.length) return { error: "La factura no existe o ya está anulada." };
  await audit(s.userId, "org.invoice_void", "organization", p.data.org_id, { invoice: p.data.id, number: rows[0].number, amount_cents: rows[0].amount_cents, reason: p.data.reason });
  revalidatePath(`/app/admin/artistas/${p.data.org_id}`);
  revalidatePath("/app/admin/dinero/facturas");
  revalidatePath("/app/artista", "layout");
  return { ok: true, info: "Factura anulada. Si corresponde, emite una factura rectificativa con un número nuevo." };
}

/**
 * Revisión de una cuenta de artista que se dio de alta sola (reunión del 07/11/2026): aceptada, ya puede enviar
 * campañas; rechazada, sigue entrando pero no puede. Se avisa por email a su equipo.
 */
export async function reviewOrganization(input: { id: string; decision: "approved" | "rejected" }): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { ok: false, error: denied };
  const p = z.object({ id: uuid(), decision: z.enum(["approved", "rejected"]) }).safeParse(input);
  if (!p.success) return { ok: false, error: "Datos no válidos" };
  const admin = createAdminClient();
  const { data: org, error } = await admin
    .from("organizations")
    .update({ review_status: p.data.decision, reviewed_at: new Date().toISOString(), reviewed_by: s.userId })
    .eq("id", p.data.id)
    .select("id, name")
    .maybeSingle();
  if (error) return { ok: false, error: dbErrorMessage(error) };
  if (!org) return { ok: false, error: "Organización no encontrada." };
  await audit(s.userId, `org.review_${p.data.decision}`, "organization", org.id);
  const ok = p.data.decision === "approved";
  await notifyOrg(
    org.id,
    ok ? `Tu cuenta de ${org.name} está aceptada` : `No hemos podido aceptar la cuenta de ${org.name}`,
    ok ? "Ya puedes crear campañas y enviarlas a revisión desde tu panel." : "Si crees que es un error, escríbenos desde Ayuda.",
    ok ? "/app/artista/campanas/nueva" : "/app/artista/ayuda",
  );
  revalidatePath("/app/admin/artistas");
  revalidatePath(`/app/admin/artistas/${org.id}`);
  return { ok: true };
}

/**
 * Borra la cuenta personal de una persona de una organización desde el admin (decisiones del 07/11/2026: el admin lo
 * puede todo). Igual que si la borrara ella (removeArtistAccount): la organización y su dinero se conservan.
 */
export async function deleteMemberAccountAdmin(userId: string, reason: string): Promise<{ ok: boolean; error?: string; info?: string }> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "org.delete");
  if (denied) return { ok: false, error: denied };
  if (!uuid().safeParse(userId).success) return { ok: false, error: "Persona no válida." };
  if (reason.trim().length < 3) return { ok: false, error: "Escribe el motivo." };
  const admin = createAdminClient();
  const { data: prof } = await admin.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (prof?.role !== "artist") return { ok: false, error: "Solo se borran desde aquí cuentas de artistas o sellos." };
  const { removeArtistAccount } = await import("@/lib/account-deletion");
  const r = await removeArtistAccount(userId, s.userId, `Baja hecha por Ritmya: ${reason.trim().slice(0, 300)}`);
  if (!r.ok) return { ok: false, error: r.error ?? "No se ha podido borrar la cuenta." };
  await audit(s.userId, "artist.delete_by_admin", "profile", userId, { reason: reason.trim().slice(0, 300), paused_orgs: r.pausedOrgs ?? [] });
  revalidatePath("/app/admin/artistas", "layout");
  return { ok: true, info: r.pausedOrgs?.length ? "Cuenta borrada. Era la única persona activa: la organización queda pausada." : "Cuenta borrada." };
}
