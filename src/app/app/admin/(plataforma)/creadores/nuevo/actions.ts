"use server";
import { scrapingEnabled } from "@/lib/scraping/apify";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createUserAsAdmin, ensureProfile } from "@/lib/admin-users";
import { measureAndStoreAccount, recomputeCreatorPrice, scrapeErrorMessage, storeManualAccount } from "@/lib/metrics";
import { dbErrorMessage } from "@/lib/db";
import { audit } from "@/lib/audit";
import { permissionError } from "@/lib/admin-permissions";
import { COUNTRIES, LANGS, NICHES } from "@/lib/niches";
import { priceEurSchema } from "@/lib/creator/validation";
import { ageCheck, ageFromBirthDate, birthDateError } from "@/lib/creator/demographics";
import { AUDIENCE_COUNTRIES } from "@/lib/pricing";
import { invalid, optionalInt, optionalNumber, z } from "@/lib/validation";
import type { ActionState } from "@/lib/action-state";

const LABELS = { full_name: "Nombre", email: "Email", birth_date: "Fecha de nacimiento", country: "País", content_language: "Idioma", audience_country: "Audiencia principal", platform: "Plataforma", handle: "Usuario", followers: "Seguidores", median_views: "Mediana de views", price_eur: "Precio por vídeo", fixed_price_eur: "Precio de colaboración de contenido", macro_price_eur: "Precio macro", macro_fee_pct: "Comisión macro", status: "Estado", internal_note: "Nota interna" };

/** Mismos campos y valores que la ficha (#168): selectores de país, idioma y audiencia; cifras con coma decimal. */
const schema = z.object({
  full_name: z.string().trim().min(2, "Escribe el nombre (mínimo 2 letras).").max(80),
  email: z.string().trim().toLowerCase().email("Email no válido."),
  country: z.string().refine((c) => COUNTRIES.some(([k]) => k === c), "Elige un país de la lista."),
  content_language: z.string().refine((c) => LANGS.some(([k]) => k === c), "Elige un idioma de la lista."),
  audience_country: z.string().refine((c) => AUDIENCE_COUNTRIES.some(([k]) => k === c), "Elige una audiencia de la lista."),
  // 18 años o más (C3 de la auditoría de Joan). Opcional si queda pendiente; obligatoria para crearlo aprobado.
  birth_date: z.string().trim().optional().superRefine((v, ctx) => {
    const e = v ? birthDateError(v) : null;
    if (e) ctx.addIssue({ code: "custom", message: ageFromBirthDate(v) != null && ageCheck(v) === "minor" ? "Tiene que tener 18 años o más." : "Revisa la fecha de nacimiento." });
  }),
  platform: z.enum(["tiktok", "instagram", "youtube"]),
  handle: z.string().trim().min(2, "Escribe el usuario o el enlace.").max(120),
  followers: optionalInt(0, 500_000_000),
  median_views: optionalInt(0, 1_000_000_000),
  measure: z.string().optional(),
  niches: z.array(z.string()).optional(),
  accepts_ugc: z.string().optional(),
  // «90,50» es 90,50 €; «1.5k» o «9.050,00» se rechazan con un mensaje (nunca se quedan con los dígitos sueltos).
  // Mismos límites que el creador en su perfil: euros enteros de 1 a 10.000.
  price_eur: optionalNumber(priceEurSchema),
  // Pendiente por defecto: aprobar exige revisar la cuenta (#168, #170).
  // «onboarding» (bloque 6a): lo invita Ritmya, hace el alta él mismo sin que le frene el mínimo y queda aprobado al terminar.
  status: z.enum(["pending", "approved", "onboarding"]).default("pending"),
  invite: z.string().optional(),
  internal_note: z.string().trim().max(2000).optional(),
  // Macroinfluencer (16/11/2026): precio fijo por vídeo (lo que cobra) y comisión especial opcional.
  macro: z.string().optional(),
  content_creator: z.string().optional(),
  macro_price_eur: optionalNumber(z.number().min(1, "Mínimo 1 €.").max(100_000, "Ese precio es demasiado alto.")),
  // Creador de contenido de música: lo que cobra por vídeo en las colaboraciones directas (no cambia sus rangos).
  fixed_price_eur: optionalNumber(z.number().min(1, "Mínimo 1 €.").max(100_000, "Ese precio es demasiado alto.")),
  macro_fee_pct: optionalNumber(z.number().min(0, "Entre 0 y 50 %.").max(50, "Entre 0 y 50 %.")),
});

export async function createCreator(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const s = await requireRole("admin");
  const denied = permissionError(s.profile, "platform.manage");
  if (denied) return { error: denied };
  const raw = { ...Object.fromEntries(formData), niches: formData.getAll("niches").map(String) };
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return invalid(parsed.error, LABELS);
  // SEC-5: el precio fijo y la comisión de un macroinfluencer son dinero: piden «Ajustar dinero».
  if (parsed.data.macro === "on" || parsed.data.content_creator === "on") {
    const deniedMoney = permissionError(s.profile, "money.adjust");
    if (deniedMoney) return { error: `Dar de alta un macroinfluencer o un creador de contenido con su precio: ${deniedMoney.charAt(0).toLowerCase()}${deniedMoney.slice(1)}` };
  }
  if (parsed.data.status === "onboarding" && parsed.data.invite !== "on") {
    return { error: "Para que haga el alta él tiene que recibir la invitación por email.", fieldErrors: { status: "Marca «Enviar invitación por email»." } };
  }
  if (parsed.data.macro === "on" && parsed.data.macro_price_eur == null) {
    return { error: "Indica el precio fijo por vídeo del macroinfluencer.", fieldErrors: { macro_price_eur: "Obligatorio para un macroinfluencer." } };
  }
  if (parsed.data.content_creator === "on" && parsed.data.fixed_price_eur == null) {
    return { error: "Indica el precio de colaboración del creador de contenido.", fieldErrors: { fixed_price_eur: "Obligatorio para un creador de contenido." } };
  }
  if (parsed.data.status === "approved" && !parsed.data.birth_date) {
    return { error: "Para crearlo aprobado hace falta su fecha de nacimiento (18 años o más).", fieldErrors: { birth_date: "Obligatoria para crearlo aprobado." } };
  }
  const d = parsed.data;
  const known = new Set<string>(NICHES.map(([k]) => k));
  const niches = [...new Set((d.niches ?? []).map((n) => n.toLowerCase()).filter((n) => known.has(n)))].slice(0, 5);
  const admin = createAdminClient();

  let userId: string;
  try {
    // Un email que ya tiene cuenta no se toca: ni se cambia su rol ni se sobrescribe su ficha.
    const r = await createUserAsAdmin({ email: d.email, fullName: d.full_name, role: "creator", invite: d.invite === "on" });
    if (r.existed) return { error: r.role === "creator" ? "Ya existe un creador con ese email. Búscalo en la lista de creadores y edítalo desde su ficha." : "Ese email ya tiene una cuenta de artista o de administrador. Usa otro email.", fieldErrors: { email: "Ya tiene cuenta." } };
    userId = r.userId;
    const finalRole = await ensureProfile(userId, "creator", d.full_name, { created: true });
    if (finalRole !== "creator") return { error: "No se pudo crear la ficha de creador para ese email." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }
  // A partir de aquí la cuenta existe: si algo falla, se dice qué y se enlaza a la ficha para terminarla (no se redirige como si todo fuera bien).
  const partial = (what: string, detail: string): ActionState => ({ error: `La cuenta se ha creado, pero ${what}: ${detail}. Termínalo desde su ficha.`, id: userId });

  const { error: pe } = await admin.from("profiles").update({ country: d.country }).eq("id", userId);
  if (pe) return partial("no se guardó el país", dbErrorMessage(pe));

  // Cuenta: medición automática si se pide y hay lector para la red (TikTok: Chartex; resto: Apify); si no, cifras manuales.
  const wantMeasure = d.measure === "on" && scrapingEnabled(d.platform);
  let measureError: string | null = null;
  if (wantMeasure) {
    try {
      await measureAndStoreAccount(userId, d.platform, d.handle);
    } catch (e) {
      measureError = scrapeErrorMessage(e);
    }
  }
  if (!wantMeasure || measureError) {
    try {
      await storeManualAccount(userId, d.platform, d.handle, d.followers ?? null, d.median_views ?? null);
    } catch (e) {
      return partial("no se guardó la cuenta social", e instanceof Error ? e.message : "error");
    }
  }

  const { error: updateError } = await admin
    .from("creators")
    .update({
      display_name: d.full_name,
      niches,
      content_language: d.content_language,
      audience_country: d.audience_country,
      accepts_ugc: d.accepts_ugc === "on",
      content_creator: d.content_creator === "on",
      ...(d.content_creator === "on" && d.fixed_price_eur != null ? { fixed_price_cents: Math.round(d.fixed_price_eur * 100) } : {}),
      // Un solo precio en campañas (21/12/2026): lo que cobra va por los rangos de sus views.
      price_cents: d.price_eur != null ? Math.round(d.price_eur * 100) : null,
      // Que haga el alta él: empieza el asistente (sin pasar por revisión al final); si no, la ficha queda hecha.
      review_status: d.status === "onboarding" ? "incomplete" : d.status,
      admin_invited: d.status === "onboarding",
      ...(d.birth_date ? { birth_date: d.birth_date } : {}),
      onboarding_step: d.status === "onboarding" ? 1 : 5,
      ...(d.macro === "on" ? { macro: true, macro_price_cents: Math.round(d.macro_price_eur! * 100), macro_fee_pct: d.macro_fee_pct ?? null } : {}),
    })
    .eq("user_id", userId);
  if (updateError) return partial("no se guardó la ficha", dbErrorMessage(updateError));
  // La nota interna va a creator_private (solo admin), no a la fila que lee el creador.
  const internalNote = [d.internal_note, measureError ? `Lectura automática falló: ${measureError}` : null].filter(Boolean).join("\n");
  if (internalNote) {
    const { error } = await admin.from("creator_private").upsert({ user_id: userId, internal_note: internalNote }, { onConflict: "user_id" });
    if (error) return partial("no se guardó la nota interna", dbErrorMessage(error));
  }
  let suggested: number | null;
  try {
    suggested = await recomputeCreatorPrice(userId);
  } catch (e) {
    return partial("no se pudo calcular el precio sugerido", e instanceof Error ? e.message : "error");
  }
  // Si hace el alta él, sin precio puesto por Ritmya lo elige en el asistente (con los límites de siempre).
  if (d.price_eur == null && suggested && d.status !== "onboarding") {
    const { error } = await admin.from("creators").update({ price_cents: suggested }).eq("user_id", userId);
    if (error) return partial("no se guardó el precio", dbErrorMessage(error));
  }

  await audit(s.userId, "creator.create_manual", "creator", userId, { email: d.email, invite: d.invite === "on", platform: d.platform, handle: d.handle, status: d.status, macro_price_cents: d.macro === "on" ? Math.round(d.macro_price_eur! * 100) : null, fixed_price_cents: d.content_creator === "on" && d.fixed_price_eur != null ? Math.round(d.fixed_price_eur * 100) : null, price_cents: d.price_eur != null ? Math.round(d.price_eur * 100) : suggested });
  redirect(`/app/admin/creadores/${userId}`);
}
