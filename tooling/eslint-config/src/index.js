import tseslint from "typescript-eslint";
import { noComments } from "./no-comments.js";

function forbid(...packages) {
  return {
    "no-restricted-imports": [
      "error",
      {
        patterns: packages.map((name) => ({
          group: [name, `${name}/*`],
          message: "This import crosses the dependency direction web → api → domain → db (ADR 0003).",
        })),
      },
    ],
  };
}

export const huygen = tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/.next/**",
      "**/.next-typecheck/**",
      "**/.turbo/**",
      "**/dist/**",
      "**/.data/**",
      "**/next-env.d.ts",
      "**/playwright-report/**",
      "**/test-results/**",
    ],
  },
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx}"],
    extends: [tseslint.configs.recommended],
    plugins: { huygen: { rules: { "no-comments": noComments } } },
    rules: { "huygen/no-comments": "error" },
  },
  {
    files: ["apps/web/**"],
    rules: forbid("@huygen/domain", "@huygen/db"),
  },
  {
    files: ["packages/api/**"],
    rules: forbid("next", "@huygen/web", "@huygen/db"),
  },
  {
    files: ["packages/domain/**"],
    rules: forbid("next", "@huygen/web", "@huygen/api"),
  },
  {
    files: ["packages/db/**"],
    rules: forbid("next", "@huygen/web", "@huygen/api", "@huygen/domain"),
  },
);
