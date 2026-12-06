// Pruebas de los esquemas de la web (src/lib/site-content.ts): enlaces seguros y lectura tolerante de config corrupta.
// Ejecutar: npm run test:web
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proyecto.supabase.co";
const sc = await import("../src/lib/site-content.ts");

test("isSafeHref acepta rutas internas, anclas, https, mailto y tel", () => {
  for (const ok of ["/", "/contacto", "/registro?ref=abc", "#faq", "/#faq", "https://viralizamos.es/x", "mailto:hola@viralizamos.es", "tel:+34 600 000 000"]) assert.ok(sc.isSafeHref(ok), ok);
});

test("isSafeHref rechaza esquemas peligrosos y dominios disfrazados", () => {
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "vbscript:x", "//evil.com", "/\\evil.com", " /contacto", "", "ftp://x.com", "https://", "<script>"]) assert.equal(sc.isSafeHref(bad), false, bad);
});

test("las URLs de archivos solo pueden ser del bucket media del proyecto", () => {
  assert.ok(sc.isMediaUrl("https://proyecto.supabase.co/storage/v1/object/public/media/hero/a.mp4"));
  assert.equal(sc.isMediaUrl("https://otro.supabase.co/storage/v1/object/public/media/hero/a.mp4"), false);
  assert.equal(sc.isMediaUrl("https://proyecto.supabase.co/storage/v1/object/public/media/hero/../x"), false);
  assert.equal(sc.isMediaUrl("https://proyecto.supabase.co/storage/v1/object/public/media/avatars/u/a.png"), false);
});

test("un valor corrupto no rompe la lectura: se usan los valores por defecto campo a campo", () => {
  const hero = sc.readObject(sc.heroBase, { title: "Hola", words: "no es una lista", word_interval_ms: "x" }, sc.DEFAULT_HERO);
  assert.equal(hero.title, "Hola");
  assert.deepEqual(hero.words, sc.DEFAULT_HERO.words);
  assert.equal(hero.word_interval_ms, sc.DEFAULT_HERO.word_interval_ms);

  const showcase = sc.readObject(sc.showcaseBase, { cards: null }, sc.DEFAULT_SHOWCASE);
  assert.deepEqual(showcase.cards, []);

  const stories = sc.readObject(sc.storiesSchema, { cards: [{ kind: "result", title: "Ok", subtitle: "" }, { kind: "otro" }, 3] }, sc.DEFAULT_STORIES);
  assert.equal(stories.cards.length, 1);

  assert.deepEqual(sc.readObject(sc.stepsBase, "basura", sc.DEFAULT_STEPS), sc.DEFAULT_STEPS);
  const nav = sc.readObject(sc.navSchema, { header: [{ label: "Malo", href: "javascript:alert(1)" }, { label: "Bueno", href: "/precios" }] }, sc.DEFAULT_NAV);
  assert.deepEqual(nav.header, [{ label: "Bueno", href: "/precios" }]);
});

test("el tema solo acepta colores hex", () => {
  const t = sc.readObject(sc.themeSchema, { brand: "red;}</style><script>x</script>" }, { background: "#fbf8f3", surface: "#ffffff", foreground: "#14213d", muted: "#5b6475", border: "#e6e1d8", brand: "#ff5a36", brand_strong: "#e6472a", brand_soft: "#ffe9e3", accent: "#c7f464", logo_height: 28, site_name: "V" });
  assert.equal(t.brand, "#ff5a36");
});

test("al guardar, un botón con texto necesita enlace y la valoración su fuente", () => {
  const r = sc.closingSchema.safeParse({ ...sc.DEFAULT_CLOSING, secondary_href: "" });
  assert.equal(r.success, false);
  assert.match(sc.describeIssues(r.error)[0], /Botón secundario \(enlace\)/);
  assert.equal(sc.showcaseSchema.safeParse({ ...sc.DEFAULT_SHOWCASE, rating: "4,7" }).success, false);
});

test("fillVars sustituye solo las variables conocidas", () => {
  assert.equal(sc.fillVars("Un {comision_retirada} % y {otra}", { comision_retirada: 10 }), "Un 10 % y {otra}");
});

test("fillVars admite dígitos en el nombre y no duplica el punto final", () => {
  assert.equal(sc.fillVars("{premio_1} y {cobro_100}", { premio_1: "25 €", cobro_100: "92,50 €" }), "25 € y 92,50 €");
  assert.equal(sc.fillVars("{titular}. Contacto", { titular: "Ritmya S.L." }), "Ritmya S.L. Contacto");
  assert.equal(sc.fillVars("{titular}. Contacto", { titular: "Ritmya" }), "Ritmya. Contacto");
  assert.equal(sc.fillVars("{nada}.", {}), "{nada}.");
});
