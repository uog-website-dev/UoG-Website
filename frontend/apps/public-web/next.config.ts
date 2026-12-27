import type { NextConfig } from "next";
import { applyDevWatchOptions } from "@uog/config/next-dev-watch.cjs";

const nextConfig: NextConfig = {
  // Transpile the shared workspace packages (TS sources).
  transpilePackages: ["@uog/ui", "@uog/types", "@uog/api-client"],
  // Poll for file changes when WATCHPACK_POLLING is set (Docker Desktop).
  webpack: (config, { dev }) => applyDevWatchOptions(config, { dev }),
  // UoGPay moved from /pay to /uogpay. Receipts printed earlier carry /pay/verify/... QR codes, so keep them working.
  async redirects() {
    return [
      { source: "/pay", destination: "/uogpay", permanent: true },
      { source: "/pay/:path*", destination: "/uogpay/:path*", permanent: true },
    ];
  },
};

export default nextConfig;
