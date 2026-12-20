#!/usr/bin/env node
/**
 * Usuarios demo para el equipo de revisión de Apple (o para enseñar la plataforma): un creador y un artista, ya
 * aceptados, con una campaña en marcha en la que el creador está dentro. Se puede ejecutar varias veces: no duplica
 * nada y, cada vez, pone contraseñas nuevas (aleatorias) y las muestra al final para copiarlas en App Store Connect.
 *
 * Uso (con las claves del proyecto en .env.local):
 *   node --env-file=.env.local scripts/crear-usuarios-demo.mjs --si
 *
 * Necesita NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY. Sin --si solo dice a qué proyecto se conectaría.
 * No crea un usuario de admin a propósito: vería datos reales (IBAN, NIF…) de los usuarios y Apple no lo necesita.
 *
 * Datos demo: la organización «Ritmya Demo» y su campaña llevan "Demo" en el nombre para distinguirlas; el saldo
 * es un ingreso ficticio (no hay dinero real detrás). Para quitarlo todo: borra la organización y los dos usuarios.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Faltan NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (usa --env-file=.env.local).");
  process.exit(1);
}
if (!process.argv.includes("--si")) {
  console.log(`Se crearían los usuarios demo en ${url}.\nVuelve a ejecutarlo con --si para hacerlo.`);
  process.exit(0);
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const must = (r, what) => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
};
// Contraseña aleatoria que cumple las reglas de la web (mayúscula, minúscula, número y símbolo).
const password = () => `Rt-${randomBytes(9).toString("base64url")}9a!`;
const legalVersion = readFileSync(new URL("../src/lib/legal-defaults.ts", import.meta.url), "utf8").match(/LEGAL_DEFAULTS_UPDATED_AT = "([\d-]+)"/)?.[1] ?? null;

// Ids fijos de los datos demo: así repetir el script actualiza en vez de duplicar.
const ORG_ID = "de000000-0000-4000-8000-0000000000a1";
const CAMPAIGN_ID = "de000000-0000-4000-8000-0000000000c1";
const DEPOSIT_KEY = "de000000-0000-4000-8000-0000000000d1";

async function findUser(email) {
  for (let page = 1; page < 50; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listar usuarios: ${error.message}`);
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u || data.users.length < 200) return u ?? null;
  }
  return null;
}

async function upsertUser(email, fullName, role) {
  const pass = password();
  const existing = await findUser(email);
  const attrs = { password: pass, email_confirm: true, user_metadata: { full_name: fullName, has_password: true }, app_metadata: role === "artist" ? { role: "artist" } : {} };
  const user = existing ? must(await db.auth.admin.updateUserById(existing.id, attrs), `actualizar ${email}`).user : must(await db.auth.admin.createUser({ email, ...attrs }), `crear ${email}`).user;
  // LOG-02: el rol se fija también en el perfil. El alta solo lo lee al crear el usuario: si un intento anterior lo dejó
  // como creador, el artista entraba en el alta de creador. Pasar a artista borra la ficha de creador vacía (trigger).
  must(await db.from("profiles").update({ role, full_name: fullName, status: "active", terms_accepted_at: new Date().toISOString(), terms_version: legalVersion }).eq("id", user.id), `perfil ${email}`);
  const saved = must(await db.from("profiles").select("role").eq("id", user.id).single(), `comprobar perfil ${email}`);
  if (saved.role !== role) throw new Error(`${email} ha quedado como ${saved.role}, no como ${role}`);
  return { id: user.id, email, password: pass };
}

const creator = await upsertUser("demo.creador@viralizamos.es", "Creador Demo", "creator");
const artist = await upsertUser("demo.artista@viralizamos.es", "Artista Demo", "artist");

// Creador aceptado, con el alta completa, una cuenta de TikTok vinculada y datos de cobro ficticios.
// Su ficha existe aunque el usuario viniera de otro rol (el alta solo la crea al registrarse como creador).
must(await db.from("creators").upsert({ user_id: creator.id, display_name: "Creador Demo" }, { onConflict: "user_id", ignoreDuplicates: true }), "ficha de creador");
must(
  await db
    .from("creators")
    .update({
      display_name: "Creador Demo",
      // LOG-01: sin fecha de nacimiento (adulta) la base de datos no deja aprobarlo; el control de edad se mantiene.
      birth_date: "1995-06-15",
      review_status: "approved",
      onboarding_step: 5,
      price_cents: 6000,
      suggested_price_cents: 6000,
      suggested_computed_cents: 6000,
      niches: ["baile", "humor"],
      audience_country: "ES",
      fiscal: { kind: "particular", is_company: false, vat_registered: false, fiscal_name: "Creador Demo", tax_id: "00000000T", address: "Calle Demo 1", city: "Madrid", postal_code: "28001", country: "ES", iban: "ES9121000418450200051332" },
    })
    .eq("user_id", creator.id),
  "creador",
);
must(
  await db.from("creator_accounts").upsert(
    { creator_id: creator.id, platform: "tiktok", handle: "ritmya.demo", url: "https://www.tiktok.com/@ritmya.demo", followers: 25000, median_views_30d: 12000, verified: true, link_status: "linked", linked_at: new Date().toISOString() },
    { onConflict: "creator_id,platform" },
  ),
  "cuenta de TikTok",
);

// Organización aceptada con el artista como propietario y saldo ficticio.
must(await db.from("organizations").upsert({ id: ORG_ID, name: "Ritmya Demo", type: "label", service_pct: 20, contact_email: artist.email, status: "active", review_status: "approved" }, { onConflict: "id" }), "organización");
must(
  await db.from("organization_members").upsert({ org_id: ORG_ID, user_id: artist.id, email: artist.email, full_name: "Artista Demo", role: "owner", status: "active", joined_at: new Date().toISOString() }, { onConflict: "org_id,email" }),
  "equipo",
);
must(await db.rpc("org_transaction", { p_org: ORG_ID, p_kind: "deposit", p_cents: 300000, p_reason: "Saldo demo (ficticio)", p_service_pct: null, p_actor: null, p_request_id: DEPOSIT_KEY }), "saldo");

// Campaña en marcha (se crea aprobada para que lleve la bolsa de premios y dure un mes desde hoy).
const { data: camp } = await db.from("campaigns").select("id, status").eq("id", CAMPAIGN_ID).maybeSingle();
if (!camp) {
  must(
    await db.from("campaigns").insert({
      id: CAMPAIGN_ID,
      org_id: ORG_ID,
      name: "Demo · Noches de verano",
      artist_name: "Artista Demo",
      song_title: "Noches de verano",
      brief: "Baila el estribillo con el sound oficial y usa #RitmyaDemo. Vídeo de 15 a 30 segundos con la cara visible.",
      budget_cents: 200000,
      max_creators: 10,
      max_videos_per_creator: 3,
      content_type: "dance_trend",
      status: "approved",
    }),
    "campaña",
  );
}
if (!camp || camp.status !== "active") must(await db.from("campaigns").update({ status: "active" }).eq("id", CAMPAIGN_ID), "poner en marcha la campaña");

// El creador dentro de la campaña (propuesta aceptada por el artista).
const { data: app } = await db.from("campaign_applications").select("id, status").eq("campaign_id", CAMPAIGN_ID).eq("creator_id", creator.id).maybeSingle();
let appId = app?.id;
if (!appId) {
  must(await db.rpc("apply_to_campaign", { p_creator: creator.id, p_campaign: CAMPAIGN_ID, p_cents: 6000, p_message: null }), "propuesta del creador");
  appId = must(await db.from("campaign_applications").select("id").eq("campaign_id", CAMPAIGN_ID).eq("creator_id", creator.id).single(), "leer propuesta").id;
}
if (app?.status !== "accepted") must(await db.rpc("accept_application", { p_app: appId, p_actor: artist.id, p_by: "org" }), "aceptar propuesta");

console.log(`
Usuarios demo listos en ${url}

  Creador (dentro de la campaña «Demo · Noches de verano»):
    ${creator.email}
    ${creator.password}

  Artista (organización «Ritmya Demo», con saldo y la campaña en marcha):
    ${artist.email}
    ${artist.password}

Copia el creador en App Store Connect → Información de inicio de sesión, y el artista en las Notas.
Las contraseñas cambian cada vez que ejecutas el script.`);
