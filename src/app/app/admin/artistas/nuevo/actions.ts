"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { accessLinkFor, createUserAsAdmin, ensureProfile } from "@/lib/admin-users";

export interface NewArtistState {
  error?: string;
  link?: string; // enlace de acceso generado para enviarlo a mano
  name?: string;
}

const url = z.string().trim().url().max(300).or(z.literal("")).optional();
const schema = z.object({
  artist_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email(),
  type: z.enum(["independent", "manager", "label", "brand"]).default("independent"),
  spotify_url: url,
  instagram_url: url,
  tiktok_url: url,
  fiscal_name: z.string().trim().max(200).optional(),
  fiscal_id: z.string().trim().max(40).optional(),
  fiscal_address: z.string().trim().max(300).optional(),
  access: z.enum(["link", "email"]).default("link"),
});

export async function createArtist(_prev: NewArtistState, formData: FormData): Promise<NewArtistState> {
  const s = await requireRole("admin");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Revisa los campos: nombre, email válido y enlaces con https://." };
  const d = parsed.data;
  const admin = createAdminClient();

  let userId: string;
  try {
    const r = await createUserAsAdmin({ email: d.email, fullName: d.artist_name, role: "artist", invite: d.access === "email" });
    userId = r.userId;
    await ensureProfile(userId, "artist", d.artist_name);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear el usuario" };
  }

  const { error } = await admin.from("artists").upsert({
    user_id: userId,
    artist_name: d.artist_name,
    type: d.type,
    spotify_url: d.spotify_url || null,
    instagram_url: d.instagram_url || null,
    tiktok_url: d.tiktok_url || null,
    fiscal_name: d.fiscal_name || null,
    fiscal_id: d.fiscal_id || null,
    fiscal_address: d.fiscal_address || null,
  });
  if (error) return { error: error.message };

  await admin.from("activity_log").insert({ actor_id: s.userId, action: "artist.create_manual", object_type: "artist", object_id: userId, details: { access: d.access, type: d.type } });

  if (d.access === "link") {
    try {
      const link = await accessLinkFor(d.email);
      return { link, name: d.artist_name };
    } catch (e) {
      return { error: `Cuenta creada, pero no se pudo generar el enlace: ${e instanceof Error ? e.message : "error"}. Genera uno desde la lista.` };
    }
  }
  redirect("/app/admin/artistas");
}

export async function generateAccessLink(email: string): Promise<{ ok: boolean; link?: string; error?: string }> {
  await requireRole("admin");
  try {
    return { ok: true, link: await accessLinkFor(email) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo generar el enlace" };
  }
}
