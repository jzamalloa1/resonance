import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The report export's headless browser opens the app at APP_INTERNAL_URL (127.0.0.1);
  // in development the server otherwise refuses it the page's scripts, and nothing hydrates.
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: true,
  // The dev badge sits over the rail's Settings link.
  devIndicators: false,
  async redirects() {
    return [{ source: "/", destination: "/explore", permanent: false }];
  },
  partialPrefetching: true,
  // Report exports run headless Chrome and build decks on the server; keep both out of the bundle.
  serverExternalPackages: ["playwright-core", "pptxgenjs"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
