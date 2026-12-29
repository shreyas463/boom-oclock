import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "ws"],
  poweredByHeader: false,
};

export default nextConfig;
