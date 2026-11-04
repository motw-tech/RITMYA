import { beforeAll, describe, expect, it } from "vitest";
import { filterNav, isUnavailable, missingCorePages, unavailableTargets } from "@/lib/site-nav";
import { CORE_PAGES, DEFAULT_FAQ, DEFAULT_SHOWCASE, DEFAULT_STEPS, DEFAULT_STORIES, type NavContent } from "@/lib/site-content";
import { collectMedia, matchesSignature, sectionVersion, unreferencedMedia } from "@/lib/web-editor";
import { safePreviewPath } from "@/lib/preview-path";
import { CONTACT_MAX_TOKEN_AGE_MS, CONTACT_MIN_FILL_MS, contactIpHash, contactTokenAge, overContactLimit, signContactToken, tokenVerdict } from "@/lib/contact-guard";

/** Tests de la lógica de la web pública y del editor (#365). Los de acceso están en src/lib/__tests__/auth.test.mjs. */

const MEDIA = "https://proyecto.supabase.co/storage/v1/object/public/media/";
beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proyecto.supabase.co";
});

describe("menú: enlaces a secciones vacías y páginas principales", () => {
  const content = {
    showcase: { ...DEFAULT_SHOWCASE, enabled: true, cards: [] },
    steps: { ...DEFAULT_STEPS, enabled: false },
    stories: DEFAULT_STORIES,
    faq: { ...DEFAULT_FAQ, enabled: true },
    cases: [],
  };

  it("unavailableTargets marca las secciones ocultas o sin contenido", () => {
    const off = unavailableTargets(content);
    expect(off.has("creadores")).toBe(true); // sin tarjetas
    expect(off.has("como-funciona")).toBe(true); // desactivada
    expect(off.has("/casos")).toBe(true); // sin casos
    expect(off.has("faq")).toBe(DEFAULT_FAQ.items.length === 0);
  });

  it("isUnavailable entiende anclas de la home y rutas con query", () => {
    const off = new Set(["historias", "/casos"]);
    expect(isUnavailable("/#historias", off)).toBe(true);
    expect(isUnavailable("#historias", off)).toBe(true);
    expect(isUnavailable("/casos?x=1", off)).toBe(true);
    expect(isUnavailable("/precios", off)).toBe(false);
  });

  it("filterNav quita del header y del footer los enlaces rotos", () => {
    const nav = { header: [{ label: "Historias", href: "/#historias" }, { label: "Precios", href: "/precios" }], footer: [{ label: "Casos", href: "/casos" }] } as unknown as NavContent;
    const r = filterNav(nav, new Set(["historias", "/casos"]));
    expect(r.header.map((l) => l.href)).toEqual(["/precios"]);
    expect(r.footer).toEqual([]);
  });

  it("missingCorePages devuelve las páginas principales que el menú no enlaza", () => {
    const nav = { header: [{ label: "Precios", href: "/precios#planes" }], footer: [{ label: "Creadores", href: "/creadores" }] } as unknown as NavContent;
    expect(missingCorePages(nav).map((p) => p.href)).toEqual(CORE_PAGES.map((p) => p.href).filter((h) => h !== "/precios" && h !== "/creadores"));
  });
});

describe("editor de la web: archivos en uso (#58, #360)", () => {
  it("collectMedia encuentra las URLs del bucket en cualquier nivel y descarta las ajenas", () => {
    const v = { image: `${MEDIA}hero/a.png`, cards: [{ src: `${MEDIA}showcase/b.mp4` }, { src: "https://otro.com/x.png" }], text: "hola" };
    expect([...collectMedia(v)].sort()).toEqual(["hero/a.png", "showcase/b.mp4"]);
  });

  it("unreferencedMedia no borra lo que otra clave (publicada o borrador) sigue usando", () => {
    const candidates = new Set(["brand/logo.png", "brand/viejo.png", "avatars/u/x.png"]);
    const config = [{ logo_url: `${MEDIA}brand/logo.png` }, { icons: { google: `${MEDIA}brand/otro.png` } }];
    // avatars/ no es una carpeta del editor: nunca se borra desde aquí.
    expect(unreferencedMedia(candidates, config)).toEqual(["brand/viejo.png"]);
  });
});

describe("firma real de las subidas (#57, #360)", () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(24).fill(0)]);
  const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
  const png = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const jpg = bytes(0xff, 0xd8, 0xff, 0xe0);
  const ico = bytes(0x00, 0x00, 0x01, 0x00);
  const mp4 = bytes(0, 0, 0, 0x18, ...ascii("ftypmp42"));
  const webp = bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP"));
  const text = bytes(...ascii("<html><script>"));

  it("los iconos solo admiten png o ico", () => {
    expect(matchesSignature("icon", png)).toBe(true);
    expect(matchesSignature("icon", ico)).toBe(true);
    expect(matchesSignature("icon", jpg)).toBe(false);
    expect(matchesSignature("icon", text)).toBe(false);
  });
  it("imágenes png/jpg/webp y vídeo mp4", () => {
    for (const b of [png, jpg, webp]) expect(matchesSignature("image", b)).toBe(true);
    expect(matchesSignature("image", text)).toBe(false);
    expect(matchesSignature("video", mp4)).toBe(true);
    expect(matchesSignature("video", png)).toBe(false);
  });
});

describe("versión de una sección para guardados concurrentes (#364)", () => {
  it("cambia si cambia lo publicado o el borrador, y no depende del formato de la fecha", () => {
    const a = sectionVersion("2026-11-04T10:00:00.123+00:00", null);
    expect(a).toBe(sectionVersion("2026-11-04T10:00:00.123Z", undefined));
    expect(a).not.toBe(sectionVersion("2026-11-04T10:00:00.124Z", null));
    expect(a).not.toBe(sectionVersion("2026-11-04T10:00:00.123Z", "2026-11-04T11:00:00Z"));
    expect(sectionVersion(null, null)).toBe("-|-");
  });
});

describe("vista previa: solo rutas de la web pública (#359)", () => {
  it("acepta rutas internas y anclas", () => {
    for (const ok of ["/", "/#creadores", "/precios", "/legal#cookies", "/casos?x=1"]) expect(safePreviewPath(ok)).toBe(ok);
  });
  it("rechaza otros dominios, paneles y API", () => {
    for (const bad of ["//evil.com", "https://evil.com", "/app/admin", "/api/vista-previa", "/\\evil.com", "javascript:alert(1)", "/a b"]) expect(safePreviewPath(bad)).toBe("/");
    expect(safePreviewPath(null)).toBe("/");
  });
});

describe("antispam del formulario de contacto", () => {
  const SECRET = "secreto";
  const t0 = 1_780_000_000_000;

  it("el token firmado da su edad; manipulado o de otro secreto, null", () => {
    const token = signContactToken(SECRET, t0);
    expect(contactTokenAge(SECRET, token, t0 + 5000)).toBe(5000);
    expect(contactTokenAge("otro", token, t0 + 5000)).toBeNull();
    expect(contactTokenAge(SECRET, token.replace(/^\d/, "9"), t0)).toBeNull();
    expect(contactTokenAge(SECRET, "123.abc", t0)).toBeNull();
    expect(contactTokenAge(SECRET, undefined, t0)).toBeNull();
  });

  it("tiempo mínimo de relleno y caducidad", () => {
    expect(tokenVerdict(null)).toBe("invalid");
    expect(tokenVerdict(CONTACT_MAX_TOKEN_AGE_MS + 1)).toBe("invalid");
    expect(tokenVerdict(CONTACT_MIN_FILL_MS - 1)).toBe("bot");
    expect(tokenVerdict(CONTACT_MIN_FILL_MS + 1)).toBe("ok");
  });

  it("límite de envíos por email o por IP", () => {
    expect(overContactLimit(0, 0)).toBe(false);
    expect(overContactLimit(3, 0)).toBe(true);
    expect(overContactLimit(0, 3)).toBe(true);
  });

  it("la IP se trunca (/24, /48) y se guarda con hash", () => {
    expect(contactIpHash(SECRET, "")).toBeNull();
    expect(contactIpHash(SECRET, "203.0.113.5")).toBe(contactIpHash(SECRET, "203.0.113.200"));
    expect(contactIpHash(SECRET, "203.0.113.5")).not.toBe(contactIpHash(SECRET, "203.0.114.5"));
    expect(contactIpHash(SECRET, "2001:db8:1:2::1")).toBe(contactIpHash(SECRET, "2001:db8:1:ffff::9"));
    expect(contactIpHash(SECRET, "203.0.113.5")).toMatch(/^[0-9a-f]{32}$/);
  });
});
