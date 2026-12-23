import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      // the service-worker kill switch must never be cached, or old workers would not notice it
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
      // Printables ownership proof: plain text, re-checked daily, so it must always be served as text and never cached for long
      { source: "/.well-known/printables-app.txt", headers: [{ key: "Content-Type", value: "text/plain; charset=utf-8" }, { key: "Cache-Control", value: "public, max-age=300" }] },
    ];
  },
};

export default nextConfig;
