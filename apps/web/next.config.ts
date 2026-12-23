import type { NextConfig } from "next";

const standalone: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: { "/**": ["../../packages/api/assets/fonts/*.woff"], "/legal/**": ["./legal/**/*.md"] },
};

const typecheck: NextConfig = {
  distDir: ".next-typecheck",
  typescript: { tsconfigPath: "tsconfig.typecheck.json" },
};

const config: NextConfig = {
  ...(process.env.NEXT_OUTPUT === "standalone" ? standalone : {}),
  ...(process.env.NEXT_OUTPUT === "typecheck" ? typecheck : {}),
  transpilePackages: ["@huygen/api", "@huygen/domain", "@huygen/db"],
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
