"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export interface ArtistState {
  ok?: boolean;
  error?: string;
}

const url = z.string().trim().url().max(300).or(z.literal("")).optional();

const schema = z.object({
  artist_name: z.string().trim().min(2).max(120),
  type: z.enum(["independent", "manager", "label", "brand"]),
  spotify_url: url,
  instagram_url: url,
  tiktok_url: url,
  fiscal_name: z.string().trim().max(200).optional(),
  fiscal_id: z.string().trim().max(40).optional(),
  fiscal_address: z.string().trim().max(300).optional(),
});

export async function saveArtist(_prev: ArtistState, formData: FormData): Promise<ArtistState> {
  const s = await requireRole("artist");
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Revisa los campos: nombre obligatorio y enlaces con https://." };
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("artists")
    .upsert({
      user_id: s.userId,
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
  await supabase.from("profiles").update({ full_name: d.artist_name }).eq("id", s.userId);
  revalidatePath("/app/artista");
  return { ok: true };
}
