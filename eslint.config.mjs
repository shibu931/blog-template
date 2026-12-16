import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Module boundaries (ARCHITECTURE.md §2) are enforced with core rules instead of a plugin:
 *  - other code imports a module only through its public entry `@/modules/<name>`;
 *  - `src/lib` is pure and isomorphic: no server, module, or database imports.
 */
const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/modules/*/*", "!@/modules/*/shared", "!@/modules/*/actions", "!@/modules/*/components"],
              message:
                "Import modules through @/modules/<name> (server) or @/modules/<name>/shared (client-safe), not internal files.",
            },
          ],
        },
      ],
    },
  },
  {
    // Inside a module, its own files may import each other with relative paths.
    files: ["src/modules/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["src/lib/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/server/*", "@/modules/*", "@/env", "mongoose", "server-only", "node:*"],
              message: "src/lib must stay pure and isomorphic.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
