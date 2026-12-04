import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Keep the repo free of Next's auto-managed AGENTS.md file.
  agentRules: false,
};

export default nextConfig;