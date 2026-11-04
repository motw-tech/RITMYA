import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests unitarios de la lógica pura (src/lib). Los de base de datos van con pgTAP: `npm run db:test`.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
