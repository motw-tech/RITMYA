import { describe, expect, it } from "vitest";
import { extensionError, privateFolder, quotaFull, safeFileName, storagePath, uploadErrorText } from "./upload-rules";

describe("safeFileName / storagePath (I1)", () => {
  it("conserva la extensión aunque el nombre sea muy largo", () => {
    const long = "Mi vídeo para la campaña de verano con un nombre larguísimo que no se acaba nunca jamás.MOV";
    const n = safeFileName(long);
    expect(n).toMatch(/\.mov$/);
    expect(n.length).toBeLessThanOrEqual(64);
    expect(n).not.toMatch(/-\.mov$/);
  });

  it("pasa la expresión de la política de Storage", () => {
    const p = storagePath("11111111-1111-1111-1111-111111111111/videos", "x".repeat(200) + ".mp4", new Date("2026-11-05T10:00:00Z"));
    expect(p.toLowerCase()).toMatch(/\.(mp4|mov|webm)$/);
    expect(p.startsWith("11111111-1111-1111-1111-111111111111/videos/20261105100000-")).toBe(true);
    expect(storagePath("u/facturas", "Factura Nº 12 (octubre).JPEG")).toMatch(/\/[0-9]{14}-[^/]+-factura-n-12-octubre\.jpeg$/);
  });

  it("quita acentos y caracteres raros, y da un nombre si no hay", () => {
    expect(safeFileName("Canción ñandú.pdf")).toBe("cancion-nandu.pdf");
    expect(safeFileName("")).toBe("archivo");
    expect(safeFileName(".mp4")).toBe("mp4");
    expect(safeFileName("sin extension")).toBe("sin-extension");
    expect(safeFileName("a.b.c.WebM")).toBe("a-b-c.webm");
  });
});

describe("cuota del bucket privado (I2)", () => {
  it("reconoce las carpetas del creador", () => {
    expect(privateFolder("11111111-1111-1111-1111-111111111111/videos")).toBe("videos");
    expect(privateFolder("11111111-1111-1111-1111-111111111111/facturas")).toBe("facturas");
    expect(privateFolder("orgs/11111111-1111-1111-1111-111111111111/facturas")).toBeNull();
    expect(privateFolder("avatars/x")).toBeNull();
  });

  it("aplica el límite de cada carpeta", () => {
    expect(quotaFull("videos", 300, 0)).toBe(true);
    expect(quotaFull("videos", 10, 3 * 1024 ** 3)).toBe(true);
    expect(quotaFull("videos", 299, 100)).toBe(false);
    expect(quotaFull("facturas", 10, 1000)).toBe(false);
  });
});

describe("uploadErrorText (I4)", () => {
  it("distingue la sesión caducada del rechazo de la política", () => {
    expect(uploadErrorText(401)).toMatch(/sesión ha caducado/);
    expect(uploadErrorText(403, "new row violates row-level security policy")).toMatch(/tipo de archivo/);
    expect(uploadErrorText(413)).toBe("El archivo pesa demasiado.");
  });
});

describe("extensionError: la extensión que exige Storage", () => {
  const u = "11111111-1111-1111-1111-111111111111";
  it("admite las de cada carpeta", () => {
    expect(extensionError(`${u}/videos`, "Mi vídeo.MP4")).toBeNull();
    expect(extensionError(`${u}/facturas`, "factura.jpeg")).toBeNull();
    expect(extensionError("avatars/x", "foto")).toBeNull();
  });
  it("explica un .m4v o un archivo sin extensión", () => {
    expect(extensionError(`${u}/videos`, "clip.m4v")).toMatch(/\.m4v.*\.mp4, \.mov o \.webm/);
    expect(extensionError(`${u}/facturas`, "factura")).toMatch(/no tiene extensión.*\.pdf, \.jpg o \.png/);
  });
});
