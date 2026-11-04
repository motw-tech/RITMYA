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

const pricingSchema = z
  .object({
    cpm_eur: z.coerce.number().min(0.1).max(1000),
    min_eur: z.coerce.number().min(0).max(100_000),
    max_eur: z.coerce.number().min(1).max(1_000_000),
    round_to_eur: z.coerce.number().min(1).max(1000),
    min_videos: z.coerce.number().int().min(1).max(100),
    creator_min_pct: z.coerce.number().int().min(1).max(100),
    creator_max_pct: z.coerce.number().int().min(100).max(1000),
    audience_factors: z.record(z.string().min(2).max(10), z.coerce.number().min(0.05).max(5)),
  })
  .refine((v) => v.max_eur >= v.min_eur, { message: "El máximo debe ser mayor o igual que el mínimo" });

export async function savePricing(input: unknown): Promise<SaveResult> {
  const p = pricingSchema.safeParse(input);
  return p.success ? upsert("pricing", p.data) : { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
}

const commissionsSchema = z
  .object({
    artist_pct: z.coerce.number().min(0).max(90),
    creator_withdraw_pct: z.coerce.number().min(0).max(90),
    fixed_pool_pct: z.coerce.number().min(0).max(100),
    bonus_pool_pct: z.coerce.number().min(0).max(100),
    bonus_multiplier: z.coerce.number().min(1).max(20),
    bonus_pct_of_price: z.coerce.number().min(0).max(200),
    referral_first_pct: z.coerce.number().min(0).max(50),
    referral_lifetime_pct: z.coerce.number().min(0).max(50),
  })
  .refine((v) => Math.abs(v.fixed_pool_pct + v.bonus_pool_pct - 100) < 0.01, { message: "Bolsa fija + bolsa bonus deben sumar 100 %" });

export async function saveCommissions(input: unknown): Promise<SaveResult> {
  const p = commissionsSchema.safeParse(input);
  return p.success ? upsert("commissions", p.data) : { ok: false, error: p.error.issues[0]?.message ?? "Revisa los campos" };
}
