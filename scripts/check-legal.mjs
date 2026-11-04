// Comprueba que /legal no publica huecos entre corchetes ("[razón social]", "[NIF]"…).
// Uso: tras `next build`, `npm run check:legal` (lee el HTML prerenderizado), o con una URL: `node scripts/check-legal.mjs https://…/legal`.
import { readFileSync } from "node:fs";

const src = process.argv[2];
const html = src?.startsWith("http") ? await (await fetch(src)).text() : readFileSync(src ?? ".next/server/app/legal.html", "utf8");
const text = html
  .replace(/<script[\s\S]*?<\/script>/g, "")
  .replace(/<style[\s\S]*?<\/style>/g, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/&[a-z]+;/g, " ");
const holes = text.match(/\[[^\]]{0,60}\]/g) ?? [];
if (holes.length) {
  console.error(`✗ /legal contiene texto entre corchetes: ${holes.slice(0, 5).join(", ")}`);
  process.exit(1);
}
if (!/Última actualización/.test(text)) {
  console.error("✗ /legal no muestra la fecha de última actualización");
  process.exit(1);
}
console.log("✓ /legal sin corchetes y con fecha de actualización");
