import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { outreachFromStatus, outreachMail, sendEmail } from "@/lib/email";
import { getOutreach } from "@/lib/config";
import { siteUrl } from "@/lib/env";
import { reportError } from "@/lib/db";
import { claimNotice, releaseNotice } from "@/lib/cron/run";
import { runActor, ScrapeError } from "@/lib/scraping/apify";
import { todayMadrid } from "@/lib/creator/rules";
import { emailInText, GENERIC_HASHTAGS, normalizeTikTokHandle, renderOutreach, type OutreachConfig } from "@/lib/outreach-defaults";
import type { OutreachLead, OutreachSearch, OutreachSeed } from "@/lib/database.types";

/**
 * Agente de captación de creadores (Admin → Creadores → Captación).
 *  1. `discover`: lanza cada búsqueda activa en TikTok (Apify, un actor de búsqueda por hashtag o texto), agrupa los
 *     vídeos por autor y guarda a cada creador nuevo con su email de la bio (si lo publica), seguidores y mediana de views.
 *  2. `send`: escribe a los contactos nuevos con email (los de más seguidores primero) hasta el límite diario,
 *     y manda el recordatorio a quien no se ha registrado ni dado de baja pasados `follow_up_days`.
 *  3. `markSignups`: cruza los emails con las cuentas creadas para contar registros.
 * Todo es idempotente: cada correo queda en outreach_messages y el límite diario se cuenta desde ahí.
 */

const SEARCH_ACTOR = () => process.env.APIFY_TIKTOK_SEARCH_ACTOR || "clockworks~tiktok-scraper";
const db = () => createAdminClient();

type AnyRecord = Record<string, unknown>;
const get = (o: unknown, path: string): unknown => path.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as AnyRecord)[k] : undefined), o);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const str = (v: unknown, max = 1000): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export interface FoundCreator {
  handle: string;
  display_name: string | null;
  bio: string | null;
  email: string | null;
  followers: number | null;
  avg_views: number | null;
  posts_seen: number;
  region: string | null;
  avatar_url: string | null;
}

/** Entrada del actor de búsqueda: hashtag o texto. */
export function searchInput(search: Pick<OutreachSearch, "kind" | "query" | "results_per_run">): Record<string, unknown> {
  const q = search.query.trim().replace(/^#/, "");
  const base = { resultsPerPage: search.results_per_run, shouldDownloadVideos: false, shouldDownloadCovers: false, shouldDownloadSubtitles: false, shouldDownloadSlideshowImages: false };
  return search.kind === "hashtag" ? { ...base, hashtags: [q] } : { ...base, searchQueries: [q], searchSection: "/video" };
}

/** Agrupa los vídeos devueltos por autor y saca el email de la bio. Solo cuentan autores con usuario. */
export function parseCreators(items: unknown[]): FoundCreator[] {
  const by = new Map<string, FoundCreator & { views: number[] }>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const handle = str(get(item, "authorMeta.name"), 80)?.replace(/^@/, "").toLowerCase();
    if (!handle || !/^[a-z0-9._]+$/.test(handle)) continue;
    const cur = by.get(handle) ?? {
      handle,
      display_name: str(get(item, "authorMeta.nickName"), 160),
      bio: str(get(item, "authorMeta.signature"), 2000),
      email: null,
      followers: num(get(item, "authorMeta.fans")) ?? num(get(item, "authorMeta.followers")),
      avg_views: null,
      posts_seen: 0,
      region: str(get(item, "authorMeta.region"), 8)?.toUpperCase() ?? null,
      avatar_url: str(get(item, "authorMeta.avatar"), 1000),
      views: [],
    };
    cur.posts_seen += 1;
    const v = num(get(item, "playCount")) ?? num(get(item, "stats.playCount"));
    if (v != null) cur.views.push(v);
    by.set(handle, cur);
  }
  return [...by.values()].map(({ views, ...c }) => ({
    ...c,
    email: emailInText(c.bio),
    avg_views: views.length ? Math.round(views.reduce((a, b) => a + b, 0) / views.length) : null,
  }));
}

function passesFilters(c: FoundCreator, cfg: OutreachConfig): boolean {
  if (c.followers != null && (c.followers < cfg.min_followers || c.followers > cfg.max_followers)) return false;
  if (cfg.regions.length && c.region && !cfg.regions.includes(c.region)) return false;
  return true;
}

type LeadOrigin = { search_id?: string | null; seed_id?: string | null; source: "search" | "following" | "related" | "mention" | "manual" };

/** Guarda creadores nuevos (o completa el email de los que no lo tenían). Devuelve cuántos se han añadido. */
export async function saveCreators(creators: FoundCreator[], origin: LeadOrigin, cfg: OutreachConfig): Promise<{ added: number; withEmail: number }> {
  const admin = db();
  let added = 0;
  let withEmail = 0;
  for (const c of creators) {
    if (!passesFilters(c, cfg)) continue;
    const { data: existing } = await admin.from("outreach_leads").select("id, email, status").eq("platform", "tiktok").eq("handle", c.handle).maybeSingle();
    if (existing) {
      // Si antes no tenía email y ahora sí, pasa a la cola.
      if (!existing.email && c.email && existing.status === "no_email") {
        const sup = await isSuppressed(c.email);
        await admin.from("outreach_leads").update({ email: c.email, bio: c.bio, followers: c.followers, avg_views: c.avg_views, status: sup ? "excluded" : "new", note: sup ? "Email en la lista de exclusión" : null, email_source: "bio", email_found_at: new Date().toISOString() }).eq("id", existing.id);
      }
      continue;
    }
    const sup = c.email ? await isSuppressed(c.email) : false;
    const { error } = await admin.from("outreach_leads").insert({
      platform: "tiktok",
      handle: c.handle,
      display_name: c.display_name,
      email: c.email,
      bio: c.bio,
      followers: c.followers,
      avg_views: c.avg_views,
      posts_seen: c.posts_seen,
      region: c.region,
      avatar_url: c.avatar_url,
      // Prueba de la base legal (pregunta 6 de Codex): perfil público, email publicado en la bio y cuándo se vio.
      profile_url: `https://www.tiktok.com/@${c.handle}`,
      email_source: c.email ? "bio" : null,
      email_found_at: c.email ? new Date().toISOString() : null,
      search_id: origin.search_id ?? null,
      seed_id: origin.seed_id ?? null,
      source: origin.source,
      status: !c.email ? "no_email" : sup ? "excluded" : "new",
      note: sup ? "Email en la lista de exclusión" : null,
    });
    if (error) {
      if (error.code !== "23505") reportError("captación: guardar creador", error, { handle: c.handle });
      continue;
    }
    added += 1;
    if (c.email && !sup) withEmail += 1;
  }
  return { added, withEmail };
}

/** Lanza una búsqueda y guarda los creadores nuevos. */
export async function runSearch(search: OutreachSearch, cfg?: OutreachConfig, timeoutSecs = 180): Promise<{ found: number; added: number; withEmail: number }> {
  const admin = db();
  const conf = cfg ?? (await getOutreach());
  let items: unknown[];
  try {
    items = await runActor(SEARCH_ACTOR(), searchInput(search), Math.max(45, timeoutSecs));
  } catch (e) {
    const msg = e instanceof ScrapeError ? e.message : e instanceof Error ? e.message : String(e);
    await admin.from("outreach_searches").update({ last_run_at: new Date().toISOString(), last_error: msg.slice(0, 500) }).eq("id", search.id);
    throw e;
  }
  const creators = parseCreators(items);
  const { added, withEmail } = await saveCreators(creators, { search_id: search.id, seed_id: search.seed_id, source: "search" }, conf);
  await admin
    .from("outreach_searches")
    .update({ last_run_at: new Date().toISOString(), last_found: creators.length, total_found: search.total_found + added, last_error: null })
    .eq("id", search.id);
  return { found: creators.length, added, withEmail };
}

/* ---------- Semillas: seguidos, menciones, relacionados y hashtags de un creador ---------- */

const str80 = (v: unknown) => (typeof v === "string" ? normalizeTikTokHandle(v) : null);

/** Datos de un vídeo del actor que sirven para explorar: menciones, hashtags y la URL del vídeo. */
export function parseSeedVideos(items: unknown[]): { mentions: string[]; hashtags: Map<string, number>; urls: string[]; followDatasetUrl: string | null } {
  const mentions = new Set<string>();
  const hashtags = new Map<string, number>();
  const urls: string[] = [];
  let followDatasetUrl: string | null = null;
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    followDatasetUrl ??= typeof get(item, "followDatasetUrl") === "string" ? (get(item, "followDatasetUrl") as string) : null;
    const url = get(item, "webVideoUrl");
    if (typeof url === "string" && /tiktok\.com\/@[^/]+\/video\/\d+/.test(url)) urls.push(url);
    for (const m of (Array.isArray(get(item, "mentions")) ? (get(item, "mentions") as unknown[]) : [])) {
      const h = str80(typeof m === "string" ? m : get(m, "uniqueId") ?? get(m, "name"));
      if (h) mentions.add(h);
    }
    for (const m of (Array.isArray(get(item, "detailedMentions")) ? (get(item, "detailedMentions") as unknown[]) : [])) {
      const h = str80(get(m, "name") ?? get(m, "uniqueId"));
      if (h) mentions.add(h);
    }
    for (const t of (Array.isArray(get(item, "hashtags")) ? (get(item, "hashtags") as unknown[]) : [])) {
      const name = String(get(t, "name") ?? (typeof t === "string" ? t : "")).toLowerCase().replace(/^#/, "").replace(/[^\p{L}\p{N}_]/gu, "");
      if (name.length < 3 || GENERIC_HASHTAGS.has(name)) continue;
      hashtags.set(name, (hashtags.get(name) ?? 0) + 1);
    }
  }
  return { mentions: [...mentions], hashtags, urls, followDatasetUrl };
}

/** Usuarios de la lista de seguidos (dataset aparte del actor). Acepta varios formatos de salida. */
export function parseFollowing(items: unknown[]): string[] {
  const out = new Set<string>();
  for (const it of items) {
    const h = str80(get(it, "uniqueId") ?? get(it, "unique_id") ?? get(it, "username") ?? get(it, "user.uniqueId") ?? get(it, "user.unique_id") ?? get(it, "authorMeta.name"));
    if (h) out.add(h);
  }
  return [...out];
}

async function fetchDataset(url: string): Promise<unknown[]> {
  const token = process.env.APIFY_TOKEN;
  const id = url.match(/datasets\/([A-Za-z0-9]+)/)?.[1];
  if (!token || !id) return [];
  const res = await fetch(`https://api.apify.com/v2/datasets/${id}/items?clean=true&limit=1000`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? data : [];
}

/**
 * Explora un creador semilla: sus últimos vídeos (menciones, hashtags, URLs), a quién sigue (si la lista es pública),
 * los vídeos relacionados con los suyos y, por último, completa bio y seguidores de los candidatos en un solo run.
 */
export async function expandSeed(seed: OutreachSeed, cfg?: OutreachConfig, opts: { deadline?: number } = {}): Promise<{ candidates: number; added: number; withEmail: number; searches: number }> {
  const admin = db();
  const conf = cfg ?? (await getOutreach());
  const deadline = opts.deadline ?? Date.now() + 280_000;
  const left = () => Math.max(0, Math.floor((deadline - Date.now()) / 1000));
  const fail = async (e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    await admin.from("outreach_seeds").update({ last_run_at: new Date().toISOString(), last_error: msg.slice(0, 500) }).eq("id", seed.id);
  };
  // 1. Vídeos de la semilla (+ lista de seguidos en un dataset aparte).
  let items: unknown[];
  try {
    const input: Record<string, unknown> = { profiles: [seed.handle], resultsPerPage: 15, profileSorting: "popular", shouldDownloadVideos: false, shouldDownloadCovers: false };
    if (conf.expand_following && conf.following_per_seed > 0) input.maxFollowingPerProfile = conf.following_per_seed;
    items = await runActor(SEARCH_ACTOR(), input, Math.min(200, Math.max(60, left() - 60)));
  } catch (e) {
    await fail(e);
    throw e;
  }
  const own = parseCreators(items).find((c) => c.handle === seed.handle);
  const seedVideos = parseSeedVideos(items);
  const candidates = new Map<string, { source: LeadOrigin["source"]; creator?: FoundCreator }>();
  for (const h of seedVideos.mentions) candidates.set(h, { source: "mention" });
  // 2. Seguidos.
  if (seedVideos.followDatasetUrl && left() > 70) {
    try {
      for (const h of parseFollowing(await fetchDataset(seedVideos.followDatasetUrl))) if (!candidates.has(h)) candidates.set(h, { source: "following" });
    } catch (e) {
      reportError("captación: seguidos", e, { seed: seed.handle });
    }
  }
  // 3. Vídeos relacionados con sus vídeos más vistos (lo que TikTok recomienda junto a ellos).
  if (conf.expand_related && seedVideos.urls.length && left() > 120) {
    try {
      const rel = await runActor(SEARCH_ACTOR(), { postURLs: seedVideos.urls.slice(0, 3), scrapeRelatedVideos: true, resultsPerPage: 20, shouldDownloadVideos: false, shouldDownloadCovers: false }, Math.min(150, left() - 70));
      for (const c of parseCreators(rel)) if (c.handle !== seed.handle && !candidates.has(c.handle)) candidates.set(c.handle, { source: "related", creator: c });
    } catch (e) {
      reportError("captación: relacionados", e, { seed: seed.handle });
    }
  }
  candidates.delete(seed.handle);
  // Fuera los que ya conocemos (contactos o semillas).
  const handles = [...candidates.keys()];
  const known = new Set<string>();
  for (let i = 0; i < handles.length; i += 200) {
    const chunk = handles.slice(i, i + 200);
    const [{ data: a }, { data: b }] = await Promise.all([admin.from("outreach_leads").select("handle").in("handle", chunk), admin.from("outreach_seeds").select("handle").in("handle", chunk)]);
    for (const r of [...(a ?? []), ...(b ?? [])]) known.add(r.handle);
  }
  for (const h of known) candidates.delete(h);
  // 4. Bio y seguidores de los que aún no tienen datos (un run con varios perfiles; los de más allá quedan para la próxima).
  const missing = [...candidates.entries()].filter(([, v]) => !v.creator || v.creator.bio == null).map(([h]) => h).slice(0, 80);
  if (missing.length && left() > 90) {
    try {
      const prof = await runActor(SEARCH_ACTOR(), { profiles: missing, resultsPerPage: 1, shouldDownloadVideos: false, shouldDownloadCovers: false }, Math.min(170, left() - 20));
      for (const c of parseCreators(prof)) {
        const cur = candidates.get(c.handle);
        if (cur) cur.creator = c;
      }
    } catch (e) {
      reportError("captación: perfiles de candidatos", e, { seed: seed.handle, n: missing.length });
    }
  }
  let added = 0;
  let withEmail = 0;
  for (const source of ["mention", "following", "related"] as const) {
    const list = [...candidates.values()].filter((v) => v.source === source && v.creator).map((v) => v.creator!);
    if (!list.length) continue;
    const r = await saveCreators(list, { seed_id: seed.id, source }, conf);
    added += r.added;
    withEmail += r.withEmail;
  }
  // 5. Sus hashtags más usados pasan a ser búsquedas (máx. 3 por semilla, sin repetir las que ya existen).
  let searches = 0;
  if (conf.expand_hashtags) {
    const top = [...seedVideos.hashtags.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([h]) => h);
    for (const q of top) {
      const { data: exists } = await admin.from("outreach_searches").select("id").eq("kind", "hashtag").ilike("query", q).maybeSingle();
      if (exists) continue;
      const { error } = await admin.from("outreach_searches").insert({ kind: "hashtag", query: q, results_per_run: 100, seed_id: seed.id, created_by: seed.created_by });
      if (!error) searches += 1;
    }
  }
  await admin
    .from("outreach_seeds")
    .update({ last_run_at: new Date().toISOString(), last_found: candidates.size, total_found: seed.total_found + added, last_error: null, display_name: own?.display_name ?? seed.display_name, followers: own?.followers ?? seed.followers })
    .eq("id", seed.id);
  return { candidates: candidates.size, added, withEmail, searches };
}

/** Semillas pendientes de explorar (nunca, o hace más de 14 días): dos por pasada, que cada una tarda minutos. */
export async function expandDueSeeds(opts: { deadline?: number; max?: number } = {}): Promise<Record<string, unknown>> {
  const deadline = opts.deadline ?? Date.now() + 250_000;
  const cfg = await getOutreach();
  const cutoff = new Date(Date.now() - 14 * 86_400_000).toISOString();
  const { data: seeds, error } = await db().from("outreach_seeds").select("*").eq("active", true).or(`last_run_at.is.null,last_run_at.lt.${cutoff}`).order("last_run_at", { ascending: true, nullsFirst: true }).limit(opts.max ?? 2);
  if (error) throw new Error(error.message);
  const out = { seeds: 0, added: 0, with_email: 0, searches: 0, errors: 0, deferred: 0 };
  for (const seed of seeds ?? []) {
    if (deadline - Date.now() < 150_000) {
      out.deferred += 1;
      continue;
    }
    try {
      const r = await expandSeed(seed, cfg, { deadline });
      out.seeds += 1;
      out.added += r.added;
      out.with_email += r.withEmail;
      out.searches += r.searches;
    } catch (e) {
      out.errors += 1;
      reportError("captación: semilla", e, { seed: seed.handle });
    }
  }
  return out;
}

/** Bola de nieve: los contactos registrados pasan a ser semilla. */
export async function seedFromSignups(): Promise<number> {
  const admin = db();
  const { data: leads } = await admin.from("outreach_leads").select("handle, display_name, followers").eq("status", "signed_up").eq("platform", "tiktok").limit(500);
  let n = 0;
  for (const l of leads ?? []) {
    const { error } = await admin.from("outreach_seeds").insert({ handle: l.handle, display_name: l.display_name, followers: l.followers, source: "signup" });
    if (!error) n += 1;
  }
  return n;
}

/** ¿Se ha dado de baja? Si la lista no se puede leer, lanza: ante la duda no se escribe a nadie (LEG-07 de Codex). */
async function isSuppressed(email: string): Promise<boolean> {
  const { data, error } = await db().from("outreach_suppressions").select("email").eq("email", email.toLowerCase()).maybeSingle();
  if (error) throw new Error(`No se pudo leer la lista de exclusión: ${error.message}`);
  return !!data;
}

/** Todas las búsquedas activas, una detrás de otra, hasta la hora límite. */
export async function discover(opts: { deadline?: number } = {}): Promise<Record<string, unknown>> {
  const deadline = opts.deadline ?? Date.now() + 200_000;
  const cfg = await getOutreach();
  const { data: searches, error } = await db().from("outreach_searches").select("*").eq("active", true).order("last_run_at", { ascending: true, nullsFirst: true });
  if (error) throw new Error(error.message);
  let run = 0;
  let added = 0;
  let withEmail = 0;
  let errors = 0;
  let deferred = 0;
  for (const s of searches ?? []) {
    const left = Math.floor((deadline - Date.now()) / 1000);
    if (left < 90) {
      deferred += 1;
      continue;
    }
    try {
      const r = await runSearch(s, cfg, Math.min(180, left - 20));
      run += 1;
      added += r.added;
      withEmail += r.withEmail;
    } catch (e) {
      errors += 1;
      reportError("captación: búsqueda", e, { search: s.query });
    }
  }
  return { searches: run, added, with_email: withEmail, errors, deferred };
}

/* ---------- Envío ---------- */

const unsubscribeUrl = (token: string) => `${siteUrl()}/api/captacion/baja?t=${token}`;
const signupUrl = (lead: Pick<OutreachLead, "handle">) => `${siteUrl()}/registro?utm_source=captacion&utm_medium=email&utm_campaign=creadores&utm_content=${encodeURIComponent(lead.handle)}`;

const fmtFollowers = (n: number | null) => (n == null ? "" : n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(".0", "")} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n));

/** Nombre corto para el saludo: primer nombre del display_name si parece un nombre; si no, el usuario. */
export function greetingName(lead: Pick<OutreachLead, "display_name" | "handle">): string {
  const raw = (lead.display_name ?? "").replace(/[^\p{L}\p{M}' -]/gu, " ").trim();
  const first = raw.split(/\s+/)[0] ?? "";
  if (first.length >= 2 && first.length <= 20 && /\p{L}/u.test(first)) return first[0].toUpperCase() + first.slice(1);
  return lead.handle;
}

export function renderStep(lead: OutreachLead, step: 1 | 2, cfg: OutreachConfig): { subject: string; title: string; paragraphs: string[]; text: string } {
  const vars = { nombre: greetingName(lead), handle: lead.handle, seguidores: fmtFollowers(lead.followers), enlace: signupUrl(lead), baja: unsubscribeUrl(lead.token) };
  const subject = renderOutreach(step === 1 ? cfg.subject_1 : cfg.subject_2, vars).trim();
  const body = renderOutreach(step === 1 ? cfg.body_1 : cfg.body_2, vars).trim();
  const paragraphs = body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  return { subject, title: subject.replace(/^re:\s*/i, ""), paragraphs, text: body };
}

/** Clave de la reserva de cada correo de captación (scheduled_notices): evita escribir dos veces el mismo paso. */
export const outreachSentKey = (leadId: string, step: 1 | 2) => `outreach:${leadId}:${step}`;

/** Envía un paso a un contacto y lo registra. Devuelve el error si lo hubo. */
export async function sendStep(lead: OutreachLead, step: 1 | 2, cfg: OutreachConfig): Promise<{ ok: boolean; error?: string; config?: boolean }> {
  const admin = db();
  if (!lead.email) return { ok: false, error: "Sin email" };
  let suppressed: boolean;
  try {
    suppressed = await isSuppressed(lead.email);
  } catch (e) {
    // Se para la pasada entera (como un error de configuración): sin la lista no se sabe a quién no escribir.
    return { ok: false, error: e instanceof Error ? e.message : "No se pudo leer la lista de exclusión", config: true };
  }
  if (suppressed) {
    await admin.from("outreach_leads").update({ status: "excluded", note: "Email en la lista de exclusión" }).eq("id", lead.id);
    return { ok: false, error: "Email excluido" };
  }
  // Reserva del envío (auditoría 25/11/2026): si el correo salió pero no se pudo guardar el contacto como enviado, en
  // la siguiente pasada no se le vuelve a escribir; se corrige su estado. Solo se libera si el envío falla.
  const sentKey = outreachSentKey(lead.id, step);
  if (!(await claimNotice(sentKey, { lead_id: lead.id, step }))) {
    await admin.from("outreach_leads").update(step === 1 ? { status: "sent" } : { status: "followed_up" }).eq("id", lead.id).in("status", step === 1 ? ["new"] : ["sent"]);
    return { ok: false, error: "Este correo ya se le envió: se ha corregido su estado." };
  }
  const r = renderStep(lead, step, cfg);
  const fromStatus = outreachFromStatus();
  const mail = outreachMail({
    to: lead.email,
    subject: r.subject,
    title: r.title,
    paragraphs: r.paragraphs,
    cta: { label: cfg.cta_label || "Registrarme en Ritmya", href: signupUrl(lead) },
    unsubscribeUrl: unsubscribeUrl(lead.token),
    handle: lead.handle,
    replyTo: cfg.reply_to || undefined,
    from: process.env.EMAIL_OUTREACH_FROM?.trim() || undefined,
  });
  const res = await sendEmail(mail, { lead_id: lead.id, handle: lead.handle, step, from: fromStatus.from });
  const ok = res.ok;
  if (!ok) await releaseNotice(sentKey);
  await admin.from("outreach_messages").insert({ lead_id: lead.id, step, subject: r.subject, body_text: r.text, ok, error: res.error?.slice(0, 500) ?? (res.skipped ? "Sin RESEND_API_KEY" : null) });
  const now = new Date().toISOString();
  if (ok) {
    const followUp = step === 1 && cfg.follow_up_days > 0 ? new Date(Date.now() + cfg.follow_up_days * 86_400_000).toISOString() : null;
    await admin
      .from("outreach_leads")
      .update(step === 1 ? { status: "sent", sent_at: now, follow_up_at: followUp, last_error: null, attempts: lead.attempts + 1 } : { status: "followed_up", follow_up_sent_at: now, last_error: null })
      .eq("id", lead.id);
  } else {
    // Error del remitente o de la cuenta de Resend (auditoría 14/11/2026): no es culpa del contacto. No se le toca y la
    // pasada se para (send), en vez de marcar como rebotados a todos los de la tanda.
    const err = res.error ?? "";
    if (/from|domain|api[ _-]?key|unauthori[sz]ed|forbidden|40[13]/i.test(err)) return { ok: false, error: err, config: true };
    const permanent = /42[02]|invalid|not valid|rejected/i.test(err);
    await admin
      .from("outreach_leads")
      .update({ attempts: lead.attempts + 1, last_error: (res.error ?? "Error").slice(0, 500), ...(permanent || lead.attempts + 1 >= 3 ? { status: "bounced" } : {}) })
      .eq("id", lead.id);
    // Sin pisar una baja anterior («unsubscribed»): esa no se puede deshacer desde el admin.
    if (permanent) await admin.from("outreach_suppressions").upsert({ email: lead.email.toLowerCase(), reason: "bounced" }, { onConflict: "email", ignoreDuplicates: true });
  }
  return { ok, error: res.error };
}

/** Correos de hoy (hora de Madrid) para el límite diario. */
export async function sentToday(): Promise<number> {
  // El desfase cambia con el horario de verano: el inicio del día en Madrid se calcula con Intl.
  const madridMidnight = madridStartOfDay(new Date()) ?? new Date(`${todayMadrid()}T00:00:00+01:00`);
  const { count } = await db().from("outreach_messages").select("id", { count: "exact", head: true }).eq("ok", true).gte("created_at", madridMidnight.toISOString());
  return count ?? 0;
}

function madridStartOfDay(now: Date): Date | null {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(now);
  const p = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  const h = p("hour") % 24;
  const ms = ((h * 60 + p("minute")) * 60 + p("second")) * 1000 + now.getMilliseconds();
  return Number.isFinite(ms) ? new Date(now.getTime() - ms) : null;
}

/** Primeros correos y recordatorios del día, hasta el límite. */
export async function send(opts: { deadline?: number } = {}): Promise<Record<string, unknown>> {
  const deadline = opts.deadline ?? Date.now() + 200_000;
  const cfg = await getOutreach();
  if (!cfg.enabled) return { skipped: "El agente está apagado (Admin → Captación)." };
  const admin = db();
  const already = await sentToday();
  let budget = Math.max(0, cfg.daily_limit - already);
  const out = { already_today: already, first: 0, follow_ups: 0, errors: 0, deferred: 0 };
  if (!budget) return { ...out, note: "Límite diario alcanzado" };

  // 1. Recordatorios vencidos (primero: ya tienen el hilo abierto).
  if (cfg.follow_up_days > 0) {
    const { data: due } = await admin.from("outreach_leads").select("*").eq("status", "sent").not("email", "is", null).lte("follow_up_at", new Date().toISOString()).order("follow_up_at").limit(budget);
    for (const lead of due ?? []) {
      if (Date.now() > deadline - 20_000) {
        out.deferred += 1;
        continue;
      }
      const r = await sendStep(lead, 2, cfg);
      if (r.config) return { ...out, errors: out.errors + 1, stopped: `Envío parado: error de configuración del correo (${r.error})` };
      if (r.ok) {
        out.follow_ups += 1;
        budget -= 1;
      } else out.errors += 1;
    }
  }
  // 2. Primeros correos: contactos nuevos con email, los de más seguidores primero.
  if (budget > 0) {
    const { data: fresh } = await admin.from("outreach_leads").select("*").eq("status", "new").not("email", "is", null).lt("attempts", 3).order("followers", { ascending: false, nullsFirst: false }).limit(budget);
    for (const lead of fresh ?? []) {
      if (Date.now() > deadline - 20_000) {
        out.deferred += 1;
        continue;
      }
      const r = await sendStep(lead, 1, cfg);
      if (r.config) return { ...out, errors: out.errors + 1, stopped: `Envío parado: error de configuración del correo (${r.error})` };
      if (r.ok) {
        out.first += 1;
        budget -= 1;
      } else out.errors += 1;
    }
  }
  return out;
}

/** Contactos que ya tienen cuenta en Ritmya. */
export async function markSignups(): Promise<number> {
  const { data, error } = await db().rpc("outreach_mark_signups");
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

/** Baja por enlace: marca el contacto y añade el email a la lista de exclusión. */
export async function unsubscribe(token: string): Promise<boolean> {
  if (!/^[0-9a-f]{32,64}$/.test(token)) return false;
  const admin = db();
  const { data: lead } = await admin.from("outreach_leads").select("id, email, status").eq("token", token).maybeSingle();
  if (!lead) return false;
  // La baja manda sobre cualquier otro motivo (rebote o exclusión manual). Si no se puede guardar, no se dice «listo».
  if (lead.email) {
    const { error } = await admin.from("outreach_suppressions").upsert({ email: lead.email.toLowerCase(), reason: "unsubscribed" });
    if (error) {
      reportError("captación: baja", error);
      return false;
    }
  }
  if (lead.status !== "signed_up") {
    const { error } = await admin.from("outreach_leads").update({ status: "unsubscribed", follow_up_at: null }).eq("id", lead.id);
    if (error) reportError("captación: baja (contacto)", error);
  }
  return true;
}

/** Tarea diaria completa: registros, búsquedas y envíos. */
export async function outreachJob(): Promise<Record<string, unknown>> {
  const deadline = Date.now() + 250_000;
  const signups = await markSignups().catch((e) => {
    reportError("captación: registros", e);
    return -1;
  });
  const cfg = await getOutreach();
  const newSeeds = cfg.auto_seed_signups ? await seedFromSignups().catch(() => 0) : 0;
  // Los correos primero (son lo que tiene hora); después semillas y búsquedas con el tiempo que quede.
  const sent = await send({ deadline: Date.now() + 60_000 });
  const seeds = await expandDueSeeds({ deadline: deadline - 100_000, max: 1 });
  const found = await discover({ deadline });
  const errors = Number(found.errors ?? 0) + Number(seeds.errors ?? 0) + Number((sent as { errors?: number }).errors ?? 0);
  return { signups, new_seeds: newSeeds, sent, seeds, found, errors };
}
