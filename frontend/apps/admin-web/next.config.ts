import type { NextConfig } from "next";
import { applyDevWatchOptions } from "@uog/config/next-dev-watch.cjs";

import { APP_BASE_PATH } from "./src/base-path";

const nextConfig: NextConfig = {
  // The admin console is served under /admin by the nginx reverse proxy.
  basePath: APP_BASE_PATH,
  // Separate diagnostic build; release measurements keep this disabled.
  reactProductionProfiling: process.env.PERF_RENDER_PROFILING === "1",
  // OAuth callback query values must not enter benchmark container logs.
  ...(process.env.PERF_INSTRUMENTATION_ENABLED === "1" ? { logging: { incomingRequests: false } } : {}),
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Dev compiles each screen the first time it is opened. The default cache
  // keeps only a couple of those screens, so moving between menus compiles
  // them again. Hold the console's screens for the session.
  onDemandEntries: {
    maxInactiveAge: 60 * 60 * 1000,
    pagesBufferLength: 20,
  },
  // Serve /admin/ as well as /admin. Without this Next.js answers /admin/
  // with a redirect to /admin, which nginx would answer with a redirect back
  // to /admin/ — an endless loop.
  skipTrailingSlashRedirect: true,
  transpilePackages: ["@uog/ui", "@uog/types", "@uog/api-client"],
  // Poll for file changes when WATCHPACK_POLLING is set (Docker Desktop).
  webpack: (config, { dev }) => applyDevWatchOptions(config, { dev }),
};

export default nextConfig;
