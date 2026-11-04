// Prueba de concurrencia de las operaciones de dinero contra Supabase LOCAL (tras `npm run db:reset`, con la semilla).
// Lanza a la vez dos aprobaciones del mismo vídeo y dos peticiones de cobro: debe salir un solo pago, un solo cargo
// y un solo cobro. Uso: node scripts/concurrencia.mjs   (lee las claves de .env.local)
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries(
  readFileSync(new URL("../.env.local", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
if (!/127\.0\.0\.1|localhost/.test(env.NEXT_PUBLIC_SUPABASE_URL ?? "")) throw new Error("Solo contra Supabase local.");
const db = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const CREATOR = "a0000000-0000-4000-8000-000000000002";
const ADMIN = "a0000000-0000-4000-8000-000000000001";
const ORG_MEMBER = "a0000000-0000-4000-8000-000000000003";
const CAMPAIGN = "d0000000-0000-4000-8000-000000000001";
let failed = false;
const check = (ok, msg) => {
  console.log(`${ok ? "OK " : "MAL"} ${msg}`);
  if (!ok) failed = true;
};

// Propuesta aceptada y un vídeo pendiente.
await db.rpc("apply_to_campaign", { p_creator: CREATOR, p_campaign: CAMPAIGN, p_cents: 10000, p_message: null });
const { data: app } = await db.from("campaign_applications").select("id, status").eq("campaign_id", CAMPAIGN).eq("creator_id", CREATOR).single();
if (app.status !== "accepted") await db.rpc("accept_application", { p_app: app.id, p_actor: ORG_MEMBER, p_by: "org" });
const { data: videoId, error: e0 } = await db.rpc("submit_video", { p_creator: CREATOR, p_campaign: CAMPAIGN, p_video_url: `https://www.tiktok.com/@c/video/${Date.now()}`, p_file_path: null, p_caption: null, p_resubmit_of: null });
if (e0) throw e0;

// Dos aprobaciones simultáneas (organización y admin).
const approvals = await Promise.all([
  db.rpc("approve_video", { p_video: videoId, p_actor: ORG_MEMBER, p_by: "org", p_comment: null }),
  db.rpc("approve_video", { p_video: videoId, p_actor: ADMIN, p_by: "admin", p_comment: null }),
]);
check(approvals.filter((r) => !r.error).length === 1, "dos aprobaciones simultáneas: solo una pasa");
const { count: earnings } = await db.from("earnings").select("id", { count: "exact", head: true }).eq("video_id", videoId).eq("kind", "video");
const { count: charges } = await db.from("org_transactions").select("id", { count: "exact", head: true }).eq("video_id", videoId).eq("kind", "charge");
check(earnings === 1 && charges === 1, `un pago (${earnings}) y un cargo (${charges})`);

// Dos peticiones de cobro simultáneas.
const payouts = await Promise.all([1, 2].map(() => db.rpc("request_payout", { p_creator: CREATOR, p_fee_pct: 10, p_min_cents: 100 })));
check(payouts.filter((r) => !r.error).length <= 1, "dos peticiones de cobro simultáneas: como mucho un cobro");
const { count: open } = await db.from("payouts").select("id", { count: "exact", head: true }).eq("creator_id", CREATOR).in("status", ["requested", "invoice_received"]);
check(open === 1, `un solo cobro abierto (${open})`);

process.exit(failed ? 1 : 0);
