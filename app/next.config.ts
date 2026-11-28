import path from "node:path";
import type { NextConfig } from "next";

// Hay un package-lock.json en $HOME: sin root explícito Turbopack vigila todo el
// home y recarga en loop. Fijamos el root del monorepo (app importa ../packages).
const repoRoot = path.join(__dirname, "..");

const nextConfig: NextConfig = {
  // Cache Components choca con useParams en rutas de chest; lo apagamos para el MVP.
  cacheComponents: false,
  async headers() {
    return [
      {
        // Public chest data (question, prize, deadline, claims). Read-only GET, so a wildcard origin is safe:
        // the embeddable widget (packages/widget) fetches it from third-party pages.
        source: "/api/chests/:id(\\d+|[a-z0-9]{8,32})",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
        ],
      },
      {
        // The popup must stay opener-reachable: do NOT set Cross-Origin-Opener-Policy: same-origin here.
        // It must never be framed (clickjacking): the proof, passkey and relayer only run top-level.
        source: "/widget/claim/:ref",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: "/widget/v1.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/entrar", destination: "/enter", permanent: true },
      { source: "/ataque", destination: "/attack", permanent: true },
      { source: "/crear", destination: "/create", permanent: true },
      { source: "/cofre/:id", destination: "/chest/:id", permanent: true },
      { source: "/cofre/:id/probando", destination: "/chest/:id", permanent: true },
      // La prueba ahora corre inline en /chest/:id (panel 03).
      { source: "/chest/:id/proving", destination: "/chest/:id", permanent: true },
      { source: "/chest/:id/error", destination: "/chest/:id", permanent: true },
      {
        source: "/cofre/:id/abierto",
        destination: "/chest/:id/claimed",
        permanent: true,
      },
      { source: "/chest/:id/opened", destination: "/chest/:id", permanent: true },
      { source: "/cofre/:id/error", destination: "/chest/:id", permanent: true },
      { source: "/panel", destination: "/dashboard", permanent: true },
      { source: "/enter", destination: "/login", permanent: false },
      { source: "/qr", destination: "/wallet", permanent: true },
      { source: "/send", destination: "/wallet?tab=send", permanent: true },
    ];
  },
  serverExternalPackages: [
    "@findloot/chest",
    "snarkjs",
    "circomlibjs",
    "passkey-kit",
  ],
  outputFileTracingRoot: repoRoot,
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  webpack: (config) => {
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      crypto: false,
      stream: false,
    };
    return config;
  },
};

export default nextConfig;
