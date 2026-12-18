import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Los componentes y paginas no hablan con los clients generados: pasan por los hooks de `src/lib/**`.
  {
    files: ["src/components/**/*.{ts,tsx}", "src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@agent-core/app-api-client", "@agent-core/app-api-client/*", "@agent-core/agent-api-client", "@agent-core/agent-api-client/*"],
              message: "Usa los hooks de `@/lib/<feature>/queries` (TanStack Query); los clients generados solo se importan desde `src/lib/**`.",
            },
          ],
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
  ]),
]);

export default eslintConfig;
