import type { NextConfig } from "next";

const standalone: NextConfig = {
  output: "standalone",
  outputFileTracingIncludes: { "/**": ["../../packages/api/assets/fonts/*.woff"] },
};

const config: NextConfig = {
  ...(process.env.NEXT_OUTPUT === "standalone" ? standalone : {}),
  transpilePackages: ["@huygen/api", "@huygen/domain", "@huygen/db"],
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
