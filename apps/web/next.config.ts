import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Dev detras de ngrok (Uber Eats OAuth/webhooks): sin esto Next bloquea /_next/* y /_next/hmr desde un host que no es
  // localhost y la pagina no hidrata (queda en blanco). Lista separada por comas en NEXT_ALLOWED_DEV_ORIGINS.
  allowedDevOrigins: (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "doable-uncork-clubhouse.ngrok-free.dev")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean),
  cacheComponents: true,
  partialPrefetching: true,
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
