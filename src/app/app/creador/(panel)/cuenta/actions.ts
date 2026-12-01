"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { clearSessionCookies, reauthenticate } from "@/lib/reauth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/pricing";
import { birthDateSchema, citySchema, countrySchema, displayNameSchema, firstIssue, genderSchema } from "@/lib/creator/validation";
import { saveProfileAndPrice } from "@/lib/creator/profile";
import { creatorCannot, toUserError, uploadFolder, verifyUpload } from "@/lib/creator/server";
import { fail, ok, type ActionResult } from "@/lib/creator/result";

/** URL pública de un archivo de avatars/<uid>/ del bucket media. */
const avatarPublicUrl = (path: string) => createAdminClient().storage.from("media").getPublicUrl(path).data.publicUrl;
/** Ruta en el bucket a partir de la URL pública guardada (solo si es de su carpeta). */
const avatarPathFromUrl = (url: string | null, userId: string) => {
  const m = url?.match(/\/storage\/v1\/object\/public\/media\/(avatars\/[^?#]+)/);
  return m && m[1].startsWith(uploadFolder("avatar", userId)) ? decodeURIComponent(m[1]) : null;
};

/**
 * Nombre, país y foto (#103, #115). La foto llega como ruta del bucket (no como URL): tiene que estar en
 * media/avatars/<uid>/ y ser una imagen jpg/png/webp/gif de 5 MB como mucho. Al cambiarla o quitarla se borran las
 * anteriores de su carpeta. Ciudad, fecha de nacimiento y género (reunión del 13/11/2026): vacíos = sin cambios (los
 * creadores antiguos pueden guardar su nombre sin rellenarlos); con valor, se validan como en el alta (18 años o más).
 */
export async function saveAccountBasics(input: { display_name: string; country: string; avatar_path?: string | null; city?: string; birth_date?: string; gender?: string }): Promise<ActionResult> {
  const s = await requireRole("creator");
  const p = z
    .object({
      display_name: displayNameSchema,
      country: countrySchema,
      avatar_path: z.string().max(300).nullable().optional(),
      city: citySchema.optional(),
      birth_date: birthDateSchema.optional(),
      gender: genderSchema.optional(),
    })
    .safeParse({ ...input, city: input.city?.trim() || undefined, birth_date: input.birth_date?.trim() || undefined, gender: input.gender || undefined });
  if (!p.success) {
    const i = firstIssue(p.error);
    return fail(i.error, i.field);
  }
  const blocked = await creatorCannot(s.userId, "profile");
  if (blocked) return fail(blocked);
  const admin = createAdminClient();
  const { data: current } = await admin.from("creators").select("avatar_url").eq("user_id", s.userId).maybeSingle();
  let avatarUrl: string | null | undefined;
  if (p.data.avatar_path === null) avatarUrl = null;
  else if (p.data.avatar_path) {
    const bad = await verifyUpload("avatar", s.userId, p.data.avatar_path);
    if (bad) return fail(bad, "avatar");
    avatarUrl = avatarPublicUrl(p.data.avatar_path);
  }
  const { error } = await admin.from("creators").update({
      display_name: p.data.display_name,
      ...(avatarUrl !== undefined ? { avatar_url: avatarUrl } : {}),
      ...(p.data.city ? { city: p.data.city } : {}),
      ...(p.data.birth_date ? { birth_date: p.data.birth_date } : {}),
      ...(p.data.gender ? { gender: p.data.gender } : {}),
    })
    .eq("user_id", s.userId);
  if (error) return fail(toUserError(error, "saveAccountBasics"));
  // El nombre de creador no sustituye al nombre real del registro (profiles.full_name): solo lo rellena si faltaba.
  const { error: e2 } = await admin.from("profiles").update({ country: p.data.country, ...(s.profile.full_name ? {} : { full_name: p.data.display_name }) }).eq("id", s.userId);
  if (e2) return fail(toUserError(e2, "saveAccountBasics: perfil", "Se ha guardado tu nombre de creador, pero no tu país. Inténtalo de nuevo."));
  // Fotos que ya no se usan (la anterior y las subidas sin guardar).
  const keep = avatarUrl === undefined ? avatarPathFromUrl(current?.avatar_url ?? null, s.userId) : avatarUrl ? p.data.avatar_path : null;
  const folder = uploadFolder("avatar", s.userId).replace(/\/$/, "");
  const { data: files } = await admin.storage.from("media").list(folder, { limit: 100 });
  const stale = (files ?? []).map((f) => `${folder}/${f.name}`).filter((f) => f !== keep);
  if (stale.length) {
    const { error: e3 } = await admin.storage.from("media").remove(stale);
    if (e3) toUserError(e3, "saveAccountBasics: borrar fotos anteriores");
  }
  revalidatePath("/app/creador", "layout");
  return ok();
}

/**
 * Perfil de creador y precio por vídeo, todo o nada (#115, #29). Si el perfil tenía cambios pendientes, al guardar
 * se reenvía a revisión.
 */
export async function saveProfile(input: { niches: string[]; favorite_artists?: string[]; content_language: string; audience_country: string; price_eur: number }): Promise<ActionResult<{ submitted: boolean }>> {
  const s = await requireRole("creator");
  const blocked = await creatorCannot(s.userId, "profile");
  if (blocked) return fail(blocked);
  const r = await saveProfileAndPrice(s, input, { resubmit: true });
  if (r.ok) revalidatePath("/app/creador", "layout");
  return r;
}

/* El cambio de email está en @/lib/password-actions (requestEmailChange): reautenticación y doble confirmación. */

/**
 * Baja de la cuenta. Reautenticación (contraseña actual, o haber entrado hace poco si la cuenta no tiene). Con saldo
 * sin cobrar (disponible o pendiente) solo sigue si el creador confirma ese mismo importe (`confirmBalanceCents`,
 * #310, D1-2): se conservan sus datos de cobro para pagárselo. Con historial de pagos la cuenta se anonimiza y se
 * conservan los registros económicos (ver account-deletion).
 */
export async function deleteMyAccount(input: { confirm: string; password?: string; confirmBalanceCents?: number }): Promise<ActionResult> {
  const s = await requireRole("creator");
  if (String(input.confirm ?? "").trim().toUpperCase() !== "BORRAR") return fail("Escribe BORRAR para confirmar.");
  const reauthError = await reauthenticate(s, typeof input.password === "string" ? input.password.slice(0, 200) : undefined);
  if (reauthError) return fail(reauthError);
  const { removeCreatorAccount } = await import("@/lib/account-deletion");
  const confirmBalanceCents = Number.isSafeInteger(input.confirmBalanceCents) && (input.confirmBalanceCents ?? 0) > 0 ? input.confirmBalanceCents : undefined;
  const r = await removeCreatorAccount(s.userId, s.userId, "Baja solicitada por el creador", { confirmBalanceCents });
  if (r.balanceCents) {
    return fail(
      confirmBalanceCents
        ? `Tu saldo sin cobrar o tus vídeos aprobados sin pagar han cambiado (ahora suman ${formatMoney(r.balanceCents)}). Recarga la página y vuelve a confirmarlo.`
        : r.unpaidCents
          ? `Tienes ${formatMoney(r.unpaidCents)} sin cobrar${r.awaitingCents ? ` y ${formatMoney(r.awaitingCents)} en vídeos aprobados sin pagar` : ""}. Pide el cobro en Mi cartera o marca que borras la cuenta igualmente.`
          : `Tienes ${formatMoney(r.awaitingCents ?? r.balanceCents)} en vídeos aprobados sin pagar: con la baja no se pagan. Espera a cobrarlos o marca que borras la cuenta igualmente.`,
    );
  }
  if (!r.ok) return fail(r.error ?? "No se ha podido dar de baja la cuenta. Escríbenos a hola@ritmya.com.");
  // Sin cookies de sesión de una cuenta que ya no existe (o que queda anonimizada y bloqueada).
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await clearSessionCookies();
  return ok();
}
