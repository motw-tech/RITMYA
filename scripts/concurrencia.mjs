// Prueba de concurrencia de las operaciones de dinero contra Supabase LOCAL (tras `npm run db:reset`, con la semilla).
// Lanza a la vez dos aprobaciones del mismo vídeo y dos peticiones de cobro: debe salir un solo pago, un solo cargo
// y un solo cobro. Uso: node scripts/concurrencia.mjs   (lee las claves de .env.local o de las variables de entorno)
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

// En la CI no hay .env.local: se usan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY del entorno (#314).
const envFile = new URL("../.env.local", import.meta.url);
const fileEnv = existsSync(envFile)
  ? Object.fromEntries(
      readFileSync(envFile, "utf8")
        .split(/\r?\n/)
        .filter((l) => l && !l.startsWith("#") && l.includes("="))
        .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    )
  : {};
const env = { ...fileEnv };
for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"]) if (process.env[k]) env[k] = process.env[k];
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
const { data: videoId, error: e0 } = await db.rpc("submit_video", { p_creator: CREATOR, p_campaign: CAMPAIGN, p_video_url: null, p_file_path: `${CREATOR}/videos/borrador-${Date.now()}.mp4`, p_caption: null, p_resubmit_of: null });
if (e0) throw e0;

// Dos aprobaciones simultáneas (organización y admin).
const approvals = await Promise.all([
  db.rpc("approve_video", { p_video: videoId, p_actor: ORG_MEMBER, p_by: "org", p_comment: null }),
  db.rpc("approve_video", { p_video: videoId, p_actor: ADMIN, p_by: "admin", p_comment: null }),
]);
check(approvals.filter((r) => !r.error).length === 1, "dos aprobaciones simultáneas: solo una pasa");

// Se paga al verificar la publicación: el creador pega el enlace y la organización y el admin la dan por buena a la vez.
const { error: e1 } = await db.rpc("submit_publication", { p_creator: CREATOR, p_video: videoId, p_url: `https://www.tiktok.com/@creadora.prueba/video/${Date.now()}`, p_platform: "tiktok", p_external_id: null });
if (e1) throw e1;
const verifications = await Promise.all([
  db.rpc("verify_publication", { p_video: videoId, p_actor: ORG_MEMBER, p_by: "org", p_ok: true, p_checks: {}, p_note: null, p_published_at: null }),
  db.rpc("verify_publication", { p_video: videoId, p_actor: ADMIN, p_by: "admin", p_ok: true, p_checks: {}, p_note: null, p_published_at: null }),
]);
check(verifications.filter((r) => !r.error).length === 1, "dos verificaciones simultáneas: solo una pasa");
const { count: earnings } = await db.from("earnings").select("id", { count: "exact", head: true }).eq("video_id", videoId).eq("kind", "video");
const { count: charges } = await db.from("org_transactions").select("id", { count: "exact", head: true }).eq("video_id", videoId).eq("kind", "charge");
check(earnings === 1 && charges === 1, `un pago (${earnings}) y un cargo (${charges})`);

// Dos peticiones de cobro simultáneas (con datos de cobro válidos aunque la base venga de antes de la semilla nueva).
await db.from("creators").update({ fiscal: { kind: "autonomo", fiscal_name: "Creadora de prueba", tax_id: "00000000T", address: "Calle Falsa 123", city: "Madrid", postal_code: "28001", country: "ES", iban: "ES9121000418450200051332" } }).eq("user_id", CREATOR);
const payouts = await Promise.all([1, 2].map(() => db.rpc("request_payout", { p_creator: CREATOR, p_fee_pct: 10, p_min_cents: 100 })));
check(payouts.filter((r) => !r.error).length <= 1, "dos peticiones de cobro simultáneas: como mucho un cobro");
const { count: open } = await db.from("payouts").select("id", { count: "exact", head: true }).eq("creator_id", CREATOR).in("status", ["requested", "invoice_received"]);
check(open === 1, `un solo cobro abierto (${open})`);

// «Pagar con Adyen» dos veces a la vez y una remesa a la vez (#300, #294): un solo reclamo y nada de remesa.
const { data: payout } = await db.from("payouts").select("id, status, net_cents, amount_cents").eq("creator_id", CREATOR).in("status", ["requested", "invoice_received"]).single();
// Si el script ya se ejecutó antes, el cobro quedó reclamado: se libera (solo en local) para repetir la prueba.
await db.from("payouts").update({ transfer_provider_ref: null, transfer_claimed_at: null }).eq("id", payout.id);
if (payout.status === "requested") await db.rpc("set_payout_status", { p_payout: payout.id, p_status: "invoice_received", p_actor: ADMIN, p_note: null, p_without_invoice: false });
const [c1, c2, batch] = await Promise.all([
  db.rpc("claim_payout_transfer", { p_payout: payout.id, p_actor: ADMIN }),
  db.rpc("claim_payout_transfer", { p_payout: payout.id, p_actor: ADMIN }),
  db.rpc("create_payout_batch", { p_payouts: [payout.id], p_reference: `VZ-CONC-${Date.now()}`, p_execution_date: new Date().toISOString().slice(0, 10), p_expected_total: payout.net_cents ?? payout.amount_cents, p_xml: "<x/>", p_debtor_iban: null, p_actor: ADMIN }),
]);
const claims = [c1, c2].filter((r) => !r.error).length;
check(claims + (batch.error ? 0 : 1) === 1, `dos «Pagar con Adyen» y una remesa a la vez: una sola vía de pago (${claims} reclamo(s), remesa ${batch.error ? "rechazada" : "creada"})`);

process.exit(failed ? 1 : 0);
