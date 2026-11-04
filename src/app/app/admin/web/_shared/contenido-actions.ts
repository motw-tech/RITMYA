"use server";
import type { Json } from "@/lib/database.types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export interface SaveResult {
  ok: boolean;
  error?: string;
}

async function upsert(key: string, value: unknown): Promise<SaveResult> {
  const s = await requireRole("admin");
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key, value: value as Json, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: error.message };
  await admin.from("activity_log").insert({ actor_id: s.userId, action: "config.update", object_type: "config", object_id: key, details: value as Json });
  revalidatePath("/", "layout");
  return { ok: true };
}

const fail = (e: z.ZodError): SaveResult => ({ ok: false, error: e.issues[0]?.message ?? "Revisa los campos" });

const statsSchema = z.object({
  creators: z.coerce.number().int().min(0),
  videos: z.coerce.number().int().min(0),
  views: z.coerce.number().int().min(0),
});
export async function saveHomeStats(input: unknown): Promise<SaveResult> {
  const p = statsSchema.safeParse(input);
  return p.success ? upsert("public.home_stats", p.data) : fail(p.error);
}

const testimonialsSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1, "Cada testimonio necesita un nombre").max(60),
      role: z.string().trim().max(40),
      quote: z.string().trim().min(1, "Cada testimonio necesita una frase").max(400),
      handle: z.string().trim().max(60),
    }),
  )
  .max(12);
export async function saveTestimonials(input: unknown): Promise<SaveResult> {
  const p = testimonialsSchema.safeParse(input);
  return p.success ? upsert("public.testimonials", p.data.map((t) => ({ ...t, handle: t.handle || undefined }))) : fail(p.error);
}

const faqSchema = z
  .array(
    z.object({
      q: z.string().trim().min(1, "Cada pregunta necesita un enunciado").max(160),
      a: z.string().trim().min(1, "Cada pregunta necesita una respuesta").max(800),
    }),
  )
  .max(20);
export async function saveFaq(input: unknown): Promise<SaveResult> {
  const p = faqSchema.safeParse(input);
  return p.success ? upsert("public.faq", p.data) : fail(p.error);
}

const num = z.preprocess((v) => (v === "" || v == null ? undefined : v), z.coerce.number().min(0).optional());
const casesSchema = z
  .array(
    z.object({
      artist: z.string().trim().min(1, "Cada caso necesita un artista").max(80),
      song: z.string().trim().max(120),
      creators: num,
      videos: num,
      views: num,
      cpm_eur: num,
      note: z.string().trim().max(300),
    }),
  )
  .max(30);
export async function saveCases(input: unknown): Promise<SaveResult> {
  const p = casesSchema.safeParse(input);
  return p.success ? upsert("public.cases", p.data.map((c) => ({ ...c, song: c.song || undefined, note: c.note || undefined }))) : fail(p.error);
}
