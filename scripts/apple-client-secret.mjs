#!/usr/bin/env node
/**
 * Genera la «Secret Key (for OAuth)» de Sign in with Apple para Supabase (Authentication → Sign In / Providers → Apple).
 *
 * Es un JWT ES256 firmado con la clave .p8 de Apple Developer (Keys → «Ritmya Sign in with Apple»). Apple no admite
 * más de 6 meses de validez, así que hay que generarlo de nuevo y pegarlo en Supabase cada 6 meses (lo avisa el script).
 *
 * Uso:  node scripts/apple-client-secret.mjs ruta/a/AuthKey_PAYT6N6WPZ.p8
 * Variables opcionales: APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_SERVICES_ID (por defecto, los de Ritmya).
 *
 * La clave .p8 es secreta: no la subas a git ni la compartas. Este script no la guarda ni la envía a ningún sitio.
 */
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";

const TEAM_ID = process.env.APPLE_TEAM_ID || "XLY28WMXMM";
const KEY_ID = process.env.APPLE_KEY_ID || "PAYT6N6WPZ";
const SERVICES_ID = process.env.APPLE_SERVICES_ID || "com.majotek.ritmya.web";
const MAX_SECONDS = 180 * 24 * 60 * 60; // un poco menos de 6 meses (Apple corta en 15 777 000 s)

const file = process.argv[2];
if (!file) {
  console.error("Uso: node scripts/apple-client-secret.mjs ruta/a/AuthKey_XXXXXXXXXX.p8");
  process.exit(1);
}

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const header = { alg: "ES256", kid: KEY_ID, typ: "JWT" };
const payload = { iss: TEAM_ID, iat: now, exp: now + MAX_SECONDS, aud: "https://appleid.apple.com", sub: SERVICES_ID };
const input = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const key = createPrivateKey(readFileSync(file, "utf8"));
// JWT ES256 = firma r||s de 64 bytes (no DER).
const signature = sign("sha256", Buffer.from(input), { key, dsaEncoding: "ieee-p1363" });

console.log(`${input}.${b64url(signature)}`);
console.error(`\nCaduca el ${new Date((now + MAX_SECONDS) * 1000).toLocaleDateString("es-ES")}: genera otra antes y pégala en Supabase.`);
