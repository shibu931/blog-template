import type { NextConfig } from "next";
import { baselineCsp } from "./src/lib/csp";

const isDev = process.env.NODE_ENV === "development";

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Baseline CSP everywhere except the strict-CSP areas, which proxy.ts covers with a
      // per-request nonce (src/lib/csp.ts). Two CSP headers would both be enforced.
      {
        source: "/((?!(?:admin|account)(?:/|$)).*)",
        headers: [{ key: "Content-Security-Policy", value: baselineCsp(isDev) }],
      },
    ];
  },
};

export default nextConfig;
