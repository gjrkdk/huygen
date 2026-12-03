import type { NextConfig } from "next";

const config: NextConfig = {
  transpilePackages: ["@huygen/api", "@huygen/domain", "@huygen/db"],
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
