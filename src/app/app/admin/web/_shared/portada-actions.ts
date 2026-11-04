"use server";
import type { Json } from "@/lib/database.types";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ClosingContent, HeroContent, NavContent, ShowcaseContent, StepsContent, StoriesContent } from "@/lib/config";

export interface HeroState {
  ok?: boolean;
  error?: string;
}

const heroSchema = z.object({
  eyebrow: z.string().trim().max(120),
  title: z.string().trim().min(1, "Falta la primera línea del titular").max(80),
  words: z.array(z.string().trim().min(1).max(60)).min(1, "Pon al menos una palabra o frase"),
  word_interval_ms: z.coerce.number().int().min(1000).max(15000),
  subtitle: z.string().trim().max(400),
  primary_label: z.string().trim().min(1).max(60),
  primary_href: z.string().trim().min(1).max(200),
  secondary_label: z.string().trim().max(60),
  secondary_href: z.string().trim().max(200),
  phone_interval_ms: z.coerce.number().int().min(2000).max(30000),
});

async function upsert(key: string, value: unknown, actor: string) {
  const admin = createAdminClient();
  const { error } = await admin.from("config").upsert({ key, value: value as Json, updated_at: new Date().toISOString() });
  if (error) return error.message;
  await admin.from("activity_log").insert({ actor_id: actor, action: "config.update", object_type: "config", object_id: key, details: value as Json });
  revalidatePath("/", "layout");
  return null;
}

export async function saveHero(_prev: HeroState, formData: FormData): Promise<HeroState> {
  const s = await requireRole("admin");
  const words = String(formData.get("words") || "")
    .split("\n")
    .map((w) => w.trim())
    .filter(Boolean);
  const parsed = heroSchema.safeParse({
    eyebrow: formData.get("eyebrow"),
    title: formData.get("title"),
    words,
    word_interval_ms: formData.get("word_interval_ms"),
    subtitle: formData.get("subtitle"),
    primary_label: formData.get("primary_label"),
    primary_href: formData.get("primary_href"),
    secondary_label: formData.get("secondary_label"),
    secondary_href: formData.get("secondary_href"),
    phone_interval_ms: formData.get("phone_interval_ms"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const err = await upsert("public.hero", parsed.data satisfies HeroContent, s.userId);
  return err ? { error: err } : { ok: true };
}

const showcaseSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().max(120),
  highlight: z.string().trim().max(120),
  subtitle: z.string().trim().max(200),
  rating: z.string().trim().max(80),
  tagline: z.string().trim().max(200),
  primary_label: z.string().trim().max(60),
  primary_href: z.string().trim().max(200),
  secondary_label: z.string().trim().max(60),
  secondary_href: z.string().trim().max(200),
  cards: z
    .array(
      z.object({
        name: z.string().trim().min(1, "Cada tarjeta necesita un nombre").max(60),
        role: z.string().trim().max(40),
        image: z.string().url().optional().or(z.literal("")),
        avatar: z.string().url().optional().or(z.literal("")),
      }),
    )
    .max(24),
});

export async function saveShowcase(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = showcaseSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const value: ShowcaseContent = {
    ...parsed.data,
    cards: parsed.data.cards.map((c) => ({ name: c.name, role: c.role, image: c.image || undefined, avatar: c.avatar || undefined })),
  };
  const err = await upsert("public.showcase", value, s.userId);
  return err ? { ok: false, error: err } : { ok: true };
}

const url = z.string().url().optional().or(z.literal(""));
const stepsSchema = z.object({
  enabled: z.boolean(),
  eyebrow: z.string().trim().max(80),
  title: z.string().trim().max(80),
  highlight: z.string().trim().max(80),
  steps: z
    .array(
      z.object({
        title: z.string().trim().min(1, "Cada paso necesita un título").max(60),
        text: z.string().trim().max(240),
        visual: z.enum(["clock", "earnings", "payment", "image", "none"]),
        image: url,
      }),
    )
    .min(1, "Pon al menos un paso")
    .max(4),
  earnings: z.object({
    creator_name: z.string().trim().max(60),
    creator_avatar: url,
    max_views: z.coerce.number().int().min(1000).max(100_000_000),
    start_views: z.coerce.number().int().min(0).max(100_000_000),
    cpm_eur: z.coerce.number().min(0.1).max(1000),
    min_eur: z.coerce.number().min(0).max(100_000),
    max_eur: z.coerce.number().min(1).max(1_000_000),
    note: z.string().trim().max(160),
  }),
  payment: z.object({
    app_name: z.string().trim().max(40),
    messages: z.array(z.string().trim().min(1).max(120)).min(1, "Pon al menos un mensaje de pago").max(12),
    time: z.string().trim().max(30),
  }),
  cta_label: z.string().trim().max(60),
  cta_href: z.string().trim().max(200),
});

export async function saveSteps(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = stepsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const d = parsed.data;
  const value: StepsContent = {
    ...d,
    steps: d.steps.map((st) => ({ ...st, image: st.image || undefined })),
    earnings: { ...d.earnings, creator_avatar: d.earnings.creator_avatar || undefined },
  };
  const err = await upsert("public.steps", value, s.userId);
  return err ? { ok: false, error: err } : { ok: true };
}

const storiesSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().max(80),
  highlight: z.string().trim().max(80),
  subtitle: z.string().trim().max(160),
  autoplay_ms: z.coerce.number().int().min(0).max(30000),
  cards: z
    .array(
      z.object({
        kind: z.enum(["result", "review"]),
        image: url,
        title: z.string().trim().min(1, "Cada tarjeta necesita un nombre o artista").max(60),
        subtitle: z.string().trim().max(80),
        quote: z.string().trim().max(300),
        stats: z.array(z.object({ label: z.string().trim().max(24), value: z.string().trim().max(16) })).max(4),
      }),
    )
    .max(16),
});

export async function saveStories(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = storiesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const value: StoriesContent = {
    ...parsed.data,
    cards: parsed.data.cards.map((k) => ({
      kind: k.kind,
      image: k.image || undefined,
      title: k.title,
      subtitle: k.subtitle,
      quote: k.kind === "review" ? k.quote || undefined : undefined,
      stats: k.kind === "result" ? k.stats.filter((t) => t.value) : undefined,
    })),
  };
  const err = await upsert("public.stories", value, s.userId);
  return err ? { ok: false, error: err } : { ok: true };
}

const closingSchema = z.object({
  enabled: z.boolean(),
  title: z.string().trim().min(1, "Falta el titular").max(100),
  text: z.string().trim().max(200),
  primary_label: z.string().trim().min(1, "Falta el texto del botón principal").max(60),
  primary_href: z.string().trim().min(1).max(200),
  secondary_label: z.string().trim().max(60),
  secondary_href: z.string().trim().max(200),
});

export async function saveClosing(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = closingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const err = await upsert("public.closing", parsed.data satisfies ClosingContent, s.userId);
  return err ? { ok: false, error: err } : { ok: true };
}

const link = z.object({ label: z.string().trim().min(1, "Cada enlace necesita un texto").max(40), href: z.string().trim().min(1, "Cada enlace necesita un destino").max(200) });
const navSchema = z.object({
  header: z.array(link).max(7),
  login_label: z.string().trim().min(1).max(30),
  signup_label: z.string().trim().min(1).max(30),
  footer_title: z.string().trim().max(40),
  footer: z.array(link).max(10),
  footer_text: z.string().trim().max(200),
  footer_email: z.string().trim().max(80),
  footer_claim: z.string().trim().max(120),
});

export async function saveNav(input: unknown): Promise<{ ok: boolean; error?: string }> {
  const s = await requireRole("admin");
  const parsed = navSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Revisa los campos" };
  const err = await upsert("public.nav", parsed.data satisfies NavContent, s.userId);
  return err ? { ok: false, error: err } : { ok: true };
}
