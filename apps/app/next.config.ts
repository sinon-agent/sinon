import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The console lives under the landing's domain at /app.
  basePath: "/app",
  // Workspace packages ship TypeScript sources.
  transpilePackages: ["@sinon/ens", "@sinon/shared"],
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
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
