import { describe, expect, it } from "vitest";
import { isOptimizableStorageImage } from "@/lib/storage-image";

const BASE = "https://proyecto.supabase.co";

describe("portadas con next/image solo desde el Storage del proyecto", () => {
  it("imagen del Storage público del proyecto: sí", () => {
    expect(isOptimizableStorageImage(`${BASE}/storage/v1/object/public/campaigns/a/portada.jpg`, BASE)).toBe(true);
    expect(isOptimizableStorageImage(`${BASE}/storage/v1/object/public/media/hero/x.webp?v=2`, `${BASE}/`)).toBe(true);
  });
  it("externas, otros proyectos, rutas privadas y SVG: no", () => {
    expect(isOptimizableStorageImage("https://cdn.example.com/portada.jpg", BASE)).toBe(false);
    expect(isOptimizableStorageImage("https://otro.supabase.co/storage/v1/object/public/a.jpg", BASE)).toBe(false);
    expect(isOptimizableStorageImage(`${BASE}/storage/v1/object/sign/a.jpg?token=x`, BASE)).toBe(false);
    expect(isOptimizableStorageImage(`${BASE}/storage/v1/object/public/a/logo.SVG`, BASE)).toBe(false);
    expect(isOptimizableStorageImage(`http://proyecto.supabase.co/storage/v1/object/public/a.jpg`, BASE)).toBe(false);
  });
  it("sin URL, sin proyecto o URL rota: no", () => {
    expect(isOptimizableStorageImage(null, BASE)).toBe(false);
    expect(isOptimizableStorageImage(`${BASE}/storage/v1/object/public/a.jpg`, "")).toBe(false);
    expect(isOptimizableStorageImage("no es una url", BASE)).toBe(false);
  });
  it("Storage local de `supabase start`: no (Next 16 no optimiza IPs locales)", () => {
    expect(isOptimizableStorageImage("http://127.0.0.1:54321/storage/v1/object/public/a.jpg", "http://127.0.0.1:54321")).toBe(false);
    expect(isOptimizableStorageImage("http://localhost:54321/storage/v1/object/public/a.jpg", "http://localhost:54321")).toBe(false);
  });
});
