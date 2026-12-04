import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      // the service-worker kill switch must never be cached, or old workers would not notice it
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default nextConfig;
