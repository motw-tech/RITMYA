import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // El registro de actividad se escribe solo con logActivity/audit (src/lib/db.ts, src/lib/audit.ts) (#345).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/db.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^(insert|upsert|update|delete)$/][callee.object.callee.property.name='from'][callee.object.arguments.0.value='activity_log']",
          message: "Escribe en activity_log con audit() (src/lib/audit.ts) o logActivity() (src/lib/db.ts), que comprueban el error.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Worktrees de agentes y artefactos locales
    ".claude/**",
    "supabase/.temp/**",
  ]),
]);

export default eslintConfig;
